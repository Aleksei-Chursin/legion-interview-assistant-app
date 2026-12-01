// Checks the public app repo's GitHub Releases for a newer version (see updateStatus.ts for what happens
// on each platform). Never interrupts: nothing pops up over the overlay; Settings shows the status.
// The one exception: when the server no longer supports this version (versionGate.ts), the window shows
// a "please update" screen with this same status.
import { autoUpdater } from "electron-updater"
import { BrowserWindow, ipcMain, app } from "electron"
import { availableStatus, installsItself, latestReleasePage, type UpdateStatus } from "./updateStatus"
import { openInBrowser } from "./ipcHandlers"
import { versionGate } from "./versionGate"

const CHECK_EVERY_MS = 4 * 60 * 60 * 1000

let status: UpdateStatus = { state: "none" }

function publish(next: UpdateStatus): void {
  status = next
  for (const win of BrowserWindow.getAllWindows()) if (!win.isDestroyed()) win.webContents.send("update-status", status)
}

export function initAutoUpdater(): void {
  ipcMain.handle("update:status", () => status)
  ipcMain.handle("update:install", () => {
    if (status.state === "ready") autoUpdater.quitAndInstall(true, true)
  })
  ipcMain.handle("update:open-download", () => openInBrowser(status.state === "download" ? status.url : latestReleasePage()))

  if (!app.isPackaged) {
    console.log("Updates: not checked in development")
    return
  }

  const canInstall = installsItself(process.platform)
  autoUpdater.autoDownload = canInstall
  autoUpdater.autoInstallOnAppQuit = canInstall
  autoUpdater.allowPrerelease = false
  autoUpdater.allowDowngrade = false
  autoUpdater.logger = null

  autoUpdater.on("update-available", (info) => {
    console.log(`Updates: version ${info.version} is available`)
    publish(availableStatus(process.platform, info.version))
  })
  autoUpdater.on("download-progress", (p) => {
    if (status.state === "downloading") publish({ ...status, percent: p.percent })
  })
  autoUpdater.on("update-downloaded", (info) => {
    console.log(`Updates: version ${info.version} downloaded; installs on quit`)
    publish({ state: "ready", version: info.version })
  })
  autoUpdater.on("error", (err) => {
    // Offline, GitHub down, or no release yet: try again at the next check. Keep a ready update.
    console.log("Updates: check failed:", String(err?.message || err).slice(0, 200))
    if (status.state === "downloading") publish({ state: "none" })
  })

  const check = () => {
    if (status.state === "ready") return
    autoUpdater.checkForUpdates().catch(() => undefined)
  }
  setTimeout(check, 30_000)
  setInterval(check, CHECK_EVERY_MS)
  // This version is no longer supported: look for the update now instead of in 30 seconds or hours.
  versionGate.on("required", check)
}
