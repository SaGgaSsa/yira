import { promises as fs } from 'node:fs'
import { isAbsolute } from 'node:path'
import { BrowserWindow, dialog, ipcMain, type OpenDialogOptions } from 'electron'
import { ENVIRONMENT_LIMITS, type DbxConnectionsResult } from '@shared/environments'
import { listDbxConnections } from '../environments/dbxServer'
import { mainText } from '../i18n'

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
