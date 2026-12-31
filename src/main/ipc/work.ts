import { BrowserWindow, ipcMain } from 'electron'
import { WORK_CALL_CHANNEL, WORK_CHANGED_CHANNEL } from '@shared/workApi'
import { createWorkCaller, type WorkCallerOptions } from '../work/workCaller'

export function registerWorkIPC(options: WorkCallerOptions): void {
  const call = createWorkCaller(options)
  ipcMain.handle(WORK_CALL_CHANNEL, (_event, name: unknown, args: unknown) => call(name, args))
  options.store.subscribe(() => {
    for (const window of BrowserWindow.getAllWindows()) {
      if (!window.isDestroyed()) window.webContents.send(WORK_CHANGED_CHANNEL)
    }
  })
}

/** Keeps the channel answering when the registry could not open, so the view can say why. */
export function registerUnavailableWorkIPC(reason: string): void {
  ipcMain.handle(WORK_CALL_CHANNEL, () => {
    throw new Error(`The work registry could not be opened: ${reason}`)
  })
}
