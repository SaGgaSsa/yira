import { promises as fs } from 'node:fs'
import { isAbsolute } from 'node:path'
import { BrowserWindow, dialog, ipcMain, type OpenDialogOptions } from 'electron'
import { ENVIRONMENT_LIMITS, type DbxConnectionsResult, type EnvironmentVariablesResult } from '@shared/environments'
import { listDbxConnections } from '../environments/dbxServer'
import { parseVariablesFile } from '../environments/environmentLaunch'
import { mainText } from '../i18n'

const MAX_VARIABLES_FILE_BYTES = 1024 * 1024

export function registerEnvironmentsIPC(): void {
  ipcMain.handle('environments:connections', (): Promise<DbxConnectionsResult> => listDbxConnections())

  ipcMain.handle('environments:missingFiles', async (_event, paths: unknown): Promise<string[]> => {
    if (
      !Array.isArray(paths)
      || paths.length > ENVIRONMENT_LIMITS.environments
      || !paths.every((path): path is string => (
        typeof path === 'string' && path.length <= ENVIRONMENT_LIMITS.path && isAbsolute(path)
      ))
    ) {
      throw new Error('Invalid variables file paths')
    }
    const present = await Promise.all(paths.map((path) => (
      fs.stat(path).then((stats) => stats.isFile(), () => false)
    )))
    return paths.filter((_path, index) => !present[index])
  })

  ipcMain.handle('environments:readVariables', async (_event, path: unknown): Promise<EnvironmentVariablesResult> => {
    if (typeof path !== 'string' || path.length > ENVIRONMENT_LIMITS.path || !isAbsolute(path)) {
      throw new Error('Invalid variables file path')
    }
    try {
      const stats = await fs.stat(path)
      if (!stats.isFile()) return { status: 'missing' }
      if (stats.size > MAX_VARIABLES_FILE_BYTES) return { status: 'error' }
      const variables = parseVariablesFile(await fs.readFile(path, 'utf8'))
      return { status: 'ok', variables: Object.entries(variables).map(([name, value]) => ({ name, value })) }
    } catch (error) {
      const missing = error instanceof Error && 'code' in error && error.code === 'ENOENT'
      return { status: missing ? 'missing' : 'error' }
    }
  })

  ipcMain.handle('environments:chooseFile', async (): Promise<string | null> => {
    const window = BrowserWindow.getFocusedWindow()
    const options: OpenDialogOptions = {
      // Variables files are often hidden ones such as `.env`.
      properties: ['openFile', 'showHiddenFiles'],
      title: mainText('selectVariablesFile'),
    }
    const result = window
      ? await dialog.showOpenDialog(window, options)
      : await dialog.showOpenDialog(options)
    return result.canceled ? null : result.filePaths[0] ?? null
  })
}
