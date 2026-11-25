// Minimal "electron" types so the main-process logic compiles for unit tests
// (the test runner swaps in a fake electron module at runtime).
export const app: any
export const ipcMain: any
export const dialog: any
export const screen: any
export const session: any
export const desktopCapturer: any
export const systemPreferences: any
export const safeStorage: any
export class BrowserWindow {
  [k: string]: any
}
