import { promises as fs } from 'fs'
import os from 'os'
import type { ShellProfileId } from '@shared/types'

export async function canonicalizeRootFolderPath(rootFolderPath: string): Promise<string> {
  const trimmed = rootFolderPath.trim()
  if (!trimmed) return ''

  try {
    return await fs.realpath(trimmed)
  } catch {
    return trimmed
  }
}

function translateWindowsDriveToWsl(rootFolderPath: string): string | null {
  const match = /^([a-zA-Z]):[\\/](.*)$/.exec(rootFolderPath.trim())
  if (!match) return null

  const drive = match[1].toLowerCase()
  const rest = match[2].replace(/\\/g, '/')
  return `/mnt/${drive}/${rest}`.replace(/\/+$/, '')
}

function translateWslUncToLinux(rootFolderPath: string): string | null {
  const normalized = rootFolderPath.trim().replace(/\//g, '\\')
  const match = /^\\\\(?:wsl\$|wsl\.localhost)\\[^\\]+\\(.+)$/.exec(normalized)
  if (!match) return null

  return `/${match[1].replace(/\\/g, '/')}`.replace(/\/+$/, '') || '/'
}

export function translateHostRootToWsl(rootFolderPath: string): string | null {
  return translateWindowsDriveToWsl(rootFolderPath) ?? translateWslUncToLinux(rootFolderPath)
}

export interface TerminalWorkspaceRootInput {
  shellProfileId: ShellProfileId
  workspaceRootFolderPath?: string
  platform?: NodeJS.Platform
  wslStartInHome?: boolean
}

export interface TerminalWorkspaceRootResult {
  cwd: string
  spawnArgs: string[]
}

export function resolveTerminalWorkspaceRoot(input: TerminalWorkspaceRootInput): TerminalWorkspaceRootResult {
  const platform = input.platform ?? os.platform()
  const rootFolderPath = input.workspaceRootFolderPath?.trim()
  const fallbackCwd = process.cwd()

  if (!rootFolderPath) {
    return {
      cwd: fallbackCwd,
      spawnArgs: input.shellProfileId === 'wsl' && input.wslStartInHome ? ['--cd', '~'] : [],
    }
  }

  if (input.shellProfileId === 'wsl' && platform === 'win32') {
    const wslPath = translateHostRootToWsl(rootFolderPath)
    if (wslPath) return { cwd: fallbackCwd, spawnArgs: ['--cd', wslPath] }
  }

  return { cwd: rootFolderPath, spawnArgs: [] }
}
