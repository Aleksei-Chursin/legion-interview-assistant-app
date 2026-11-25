import { globalShortcut, app, BrowserWindow } from "electron"
import { execFile } from "child_process"
import { takenNote } from "./shortcutNotes"
import { IShortcutsHelperDeps } from "./main"
import { configHelper } from "./ConfigHelper"
import { adjustTransparency } from "./appearanceHelper"
import {
  SHORTCUT_ACTIONS,
  ShortcutId,
  checkShortcut,
  overridesFrom,
  resolveShortcuts,
  setShortcut as applyChange,
} from "./shortcutConfig"

export type ShortcutState = "ok" | "off" | "taken" | "invalid"

export interface ShortcutInfo {
  id: ShortcutId
  label: string
  description: string
  group: string
  accelerator: string
  default: string
  state: ShortcutState
  warning?: string
  /** Why it couldn't be registered (state "taken" or "invalid"). */
  problem?: string
}

export interface ShortcutList {
  platform: string
  paused: boolean
  items: ShortcutInfo[]
}

export class ShortcutsHelper {
  private deps: IShortcutsHelperDeps
  private states = new Map<ShortcutId, ShortcutState>()
  private paused = false
  private pauseTimer: NodeJS.Timeout | null = null
  private quitHookAdded = false
  /** Process names running when a shortcut was found taken: helps say which program owns it. */
  private running: string[] = []
  private runningCheckedAt = 0

  constructor(deps: IShortcutsHelperDeps) {
    this.deps = deps
  }



  private send(channel: string): void {
    const win = this.deps.getMainWindow()
    if (win && !win.isDestroyed()) win.webContents.send(channel)
  }

  private zoom(delta: number | null): void {
    const win = this.deps.getMainWindow()
    if (!win) return
    const level = delta === null ? 0 : Math.max(-3, Math.min(4, win.webContents.getZoomLevel() + delta))
    win.webContents.setZoomLevel(level)
    configHelper.updateConfig({ zoomLevel: level })
    // Bigger text needs a bigger window (page sizes are reported unzoomed).
    this.deps.refreshWindowSize()
  }

  async takeScreenshot(): Promise<void> {
    const mainWindow = this.deps.getMainWindow()
    if (!mainWindow) return
    try {
      const screenshotPath = await this.deps.takeScreenshot()
      const preview = await this.deps.getImagePreview(screenshotPath)
      mainWindow.webContents.send("screenshot-taken", { path: screenshotPath, preview })
    } catch (error) {
      console.error("Error capturing screenshot:", error)
    }
  }

  /** Solve what's on screen: takes a screenshot first if there's none yet. */
  public async solve(): Promise<void> {
    // One key for the usual case: nothing captured yet means "capture this screen and solve it".
    const pending = this.deps.getView() === "queue" ? this.deps.getScreenshotQueue() : this.deps.getExtraScreenshotQueue()
    if (pending.length === 0) await this.takeScreenshot()
    await this.deps.processingHelper?.processScreenshots()
  }

  private reset(): void {
    this.deps.processingHelper?.cancelOngoingRequests()
    this.deps.clearQueues()
    this.deps.setView("queue")
    this.send("reset-view")
    this.send("reset")
  }

  private handlers(): Record<ShortcutId, () => void> {
    return {
      screenshot: () => void this.takeScreenshot(),
      solve: () => void this.solve(),
      deleteLast: () => this.send("delete-last-screenshot"),
      reset: () => this.reset(),
      toggleWindow: () => this.deps.toggleMainWindow(),
      scrollUp: () => this.deps.scrollAnswer(-1),
      scrollDown: () => this.deps.scrollAnswer(1),
      moveLeft: () => this.deps.moveWindowLeft(),
      moveRight: () => this.deps.moveWindowRight(),
      moveUp: () => this.deps.moveWindowUp(),
      moveDown: () => this.deps.moveWindowDown(),
      liveToggle: () => this.send("live-toggle"),
      liveAnswer: () => this.send("live-answer-shortcut"),
      liveDeep: () => this.send("live-deep-shortcut"),
      liveChat: () => {
        const win = this.deps.getMainWindow()
        if (!win) return
        // Typing needs keyboard focus; the overlay normally never takes it.
        win.setIgnoreMouseEvents(false)
        win.focus()
        win.webContents.send("live-chat-shortcut")
      },
      // Panel backgrounds only; the text stays solid.
      opacityDown: () => adjustTransparency(0.1),
      opacityUp: () => adjustTransparency(-0.1),
      zoomIn: () => this.zoom(0.5),
      zoomOut: () => this.zoom(-0.5),
      zoomReset: () => this.zoom(null),
      quit: () => app.quit(),
    }
  }

  private resolved(): Record<ShortcutId, string> {
    return resolveShortcuts(configHelper.loadConfig().shortcuts, process.platform)
  }

  /** (Re)registers every shortcut from the saved settings. Keys another app already owns are reported, not fatal. */
  public registerGlobalShortcuts(): void {
    globalShortcut.unregisterAll()
    this.states.clear()
    const keys = this.resolved()
    const handlers = this.handlers()
    for (const a of SHORTCUT_ACTIONS) {
      const acc = keys[a.id]
      if (!acc) {
        this.states.set(a.id, "off")
        continue
      }
      try {
        const run = handlers[a.id]
        const ok = globalShortcut.register(acc, () => {
          console.log(`Shortcut ${acc} -> ${a.id}`)
          run()
        })
        this.states.set(a.id, ok ? "ok" : "taken")
        if (!ok) console.warn(`Shortcut ${acc} for ${a.id} is used by another app`)
      } catch (err) {
        console.warn(`Shortcut ${acc} for ${a.id} couldn't be registered:`, err)
        this.states.set(a.id, "invalid")
      }
    }
    this.paused = false
    console.log(
      "Shortcuts registered:",
      SHORTCUT_ACTIONS.map((a) => `${a.id}=${keys[a.id] || "off"}${this.states.get(a.id) === "ok" || !keys[a.id] ? "" : ` (${this.states.get(a.id)})`}`).join(", ")
    )
    if ([...this.states.values()].includes("taken")) void this.lookForOwners()
    if (!this.quitHookAdded) {
      this.quitHookAdded = true
      app.on("will-quit", () => globalShortcut.unregisterAll())
    }
  }

  /** While a key is being recorded in Settings, shortcuts must not fire (pressing Ctrl+Alt+H would hide the window). */
  public pause(): void {
    globalShortcut.unregisterAll()
    this.paused = true
    if (this.pauseTimer) clearTimeout(this.pauseTimer)
    // Never leave the member without shortcuts if the Settings window loses track of the recording.
    this.pauseTimer = setTimeout(() => this.resume(), 20_000)
  }

  public resume(): void {
    if (this.pauseTimer) clearTimeout(this.pauseTimer)
    this.pauseTimer = null
    if (this.paused) this.registerGlobalShortcuts()
  }

  /** Lists running programs (once a minute at most) and tells every window the notes may be more specific now. */
  private async lookForOwners(): Promise<void> {
    if (Date.now() - this.runningCheckedAt < 60_000) return
    this.runningCheckedAt = Date.now()
    this.running = await runningProcessNames()
    const list = this.list()
    for (const w of BrowserWindow.getAllWindows()) if (!w.isDestroyed()) w.webContents.send("shortcuts-changed", list)
  }

  public list(): ShortcutList {
    const keys = this.resolved()
    return {
      platform: process.platform,
      paused: this.paused,
      items: SHORTCUT_ACTIONS.map((a) => ({
        id: a.id,
        label: a.label,
        description: a.description,
        group: a.group,
        accelerator: keys[a.id],
        default: a.default,
        state: keys[a.id] ? this.states.get(a.id) || "ok" : "off",
        warning: keys[a.id] ? checkShortcut(keys[a.id], process.platform).warning : undefined,
        problem:
          this.states.get(a.id) === "taken"
            ? takenNote(keys[a.id], process.platform, this.running)
            : this.states.get(a.id) === "invalid"
              ? `${process.platform === "darwin" ? "macOS" : "Windows"} refused this combination. Pick another key.`
              : undefined,
      })),
    }
  }

  /** Saves one change and re-registers. */
  public set(id: string, accelerator: string): { ok: boolean; error?: string; warning?: string; list: ShortcutList } {
    const config = configHelper.loadConfig()
    const result = applyChange(config.shortcuts, id, accelerator, process.platform)
    if (result.ok) {
      configHelper.updateConfig({ shortcuts: overridesFrom(result.resolved) })
    }
    this.registerGlobalShortcuts()
    // A key another app owns shows up as the item's state in the list.
    return { ok: result.ok, error: result.error, warning: result.warning, list: this.list() }
  }

  public resetAll(): ShortcutList {
    configHelper.updateConfig({ shortcuts: {} })
    this.registerGlobalShortcuts()
    return this.list()
  }
}

/** Names of running programs (tasklist on Windows, ps elsewhere); empty if that fails. */
function runningProcessNames(): Promise<string[]> {
  return new Promise((resolve) => {
    const win = process.platform === "win32"
    const cmd = win ? "tasklist" : "ps"
    const args = win ? ["/fo", "csv", "/nh"] : ["-axo", "comm="]
    execFile(cmd, args, { timeout: 4000, windowsHide: true, maxBuffer: 4 * 1024 * 1024 }, (err, stdout) => {
      if (err || !stdout) return resolve([])
      const names = String(stdout)
        .split(/\r?\n/)
        .map((line) => (win ? line.split('","')[0].replace(/^"/, "") : line.split("/").pop() || ""))
        .map((n) => n.trim())
        .filter(Boolean)
      resolve(names)
    })
  })
}
