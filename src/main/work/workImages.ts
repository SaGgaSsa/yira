import { randomUUID } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, readdirSync, rmdirSync, rmSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { basename, dirname, extname, join, relative, resolve } from 'node:path'
import type { AgentPromptImageAttachment } from '@shared/types'
import { WORK_LIMITS } from '@shared/work'
import { agentPromptImageMimeType, normalizeAgentPromptImages } from '../agents/promptImages'
import { WorkError } from './workStoreContract'

export interface WorkImageFolders {
  /** Each work keeps its copies in a subfolder named after its id. */
  directory: string
  /** Where the interface saves what the user pastes. Yira prunes it, so works copy from it. */
  sourceDirectory: string
}

const isMissingFile = (error: unknown): boolean => (error as NodeJS.ErrnoException).code === 'ENOENT'

function missingImage(number: number): WorkError {
  return new WorkError(`The file of [Image #${number}] no longer exists. Remove that image and paste it again.`)
}

/** Cleanup is best effort: a locked file must not break the action. */
function removeQuietly(path: string): void {
  try {
    rmSync(path, { force: true })
  } catch {
    // Left behind until the next change of the images of its work.
  }
}

/**
 * The images of a work, copying into its folder the ones just pasted. Every file it creates is added to
 * `copied`, so the caller can remove them if the change is not saved.
 */
export function storeWorkImages(
  folders: WorkImageFolders,
  workId: string,
  value: unknown,
  copied: string[],
): AgentPromptImageAttachment[] {
  if (!Array.isArray(value) || value.length > WORK_LIMITS.images) {
    throw new WorkError(`images must list at most ${WORK_LIMITS.images} images.`)
  }
  const folder = resolve(folders.directory, workId)
  let images: AgentPromptImageAttachment[]
  try {
    // Only these two folders: the interface must not be able to make Yira read any other file.
    images = normalizeAgentPromptImages([folders.sourceDirectory, folder], value)
  } catch {
    throw new WorkError('Invalid images: paste each one again, each with its own number from 1 to 999.')
  }

  return images.map(({ number, path }) => {
    if (relative(folder, dirname(path)) === '') {
      const kept = join(folder, basename(path))
      if (!existsSync(kept)) throw missingImage(number)
      return { number, path: kept }
    }
    const target = join(folder, randomUUID() + extname(path).toLowerCase())
    mkdirSync(folder, { recursive: true })
    copied.push(target)
    try {
      copyFileSync(path, target)
    } catch (error) {
      throw isMissingFile(error) ? missingImage(number) : error
    }
    return { number, path: target }
  })
}

/** Undoes the copies of a change that was not saved. */
export function removeCopiedImages(copied: readonly string[]): void {
  if (copied.length === 0) return
  copied.forEach(removeQuietly)
  try {
    rmdirSync(dirname(copied[0]!))
  } catch {
    // The work has earlier images there.
  }
}

/** Removes from the folder of a work the files it no longer lists. */
export function pruneWorkImages(
  folders: WorkImageFolders,
  workId: string,
  images: readonly AgentPromptImageAttachment[],
): void {
  const folder = resolve(folders.directory, workId)
  const kept = new Set(images.map(({ path }) => basename(path).toLowerCase()))
  let names: string[]
  try {
    names = readdirSync(folder)
  } catch {
    return
  }
  for (const name of names) {
    if (!kept.has(name.toLowerCase())) removeQuietly(join(folder, name))
  }
}

export async function readWorkImage({ number, path }: AgentPromptImageAttachment): Promise<string> {
  try {
    const data = await readFile(path)
    return `data:${agentPromptImageMimeType(path)};base64,${data.toString('base64')}`
  } catch (error) {
    throw isMissingFile(error) ? missingImage(number) : error
  }
}
