import { app, BrowserWindow, screen, ipcMain, safeStorage, shell, clipboard } from "electron"
import { logFilePath, logTail, startLogFile } from "./logFile"
import path from "path"
import fs from "fs"
import { initializeIpcHandlers, openInBrowser } from "./ipcHandlers"
import { ProcessingHelper } from "./ProcessingHelper"
import { ScreenshotHelper } from "./ScreenshotHelper"
import { ShortcutsHelper } from "./shortcuts"
import { initAutoUpdater } from "./autoUpdater"
import { initVersionGate, versionGate } from "./versionGate"
import { configHelper } from "./ConfigHelper"
import { initAppearance, getAppearance, onAppearanceChange } from "./appearanceHelper"
import { windowBackground } from "./appearance"
import { authHelper } from "./AuthHelper"
import { LiveHelper, problemContext } from "./live/liveHelper"
import { enableSystemAudioCapture, registerLiveIpc } from "./live/liveIpc"
import type { WSLike } from "./live/realtimeTranscriber"
import { ScreenContext } from "./live/screenContext"
import { createScreenCapture } from "./live/screenCapture"
import { postAssistJson } from "./live/assistClient"
import { EncryptedStore, safeStorageCipher } from "./secureStore"
import { PrepManager } from "./prep/prepManager"
import { SessionStore } from "./sessions/sessionStore"
import { apiUrl } from "./legionConfig"
import { fitHeight } from "./windowFit"
import * as dotenv from "dotenv"

// Constants
const isDev = process.env.NODE_ENV === "development"

// Application State
const state = {
  // Window management properties
  mainWindow: null as BrowserWindow | null,
  isWindowVisible: false,
  windowPosition: null as { x: number; y: number } | null,
  windowSize: null as { width: number; height: number } | null,
  screenWidth: 0,
  screenHeight: 0,
  step: 0,
  currentX: 0,
  currentY: 0,

  // Application helpers
  screenshotHelper: null as ScreenshotHelper | null,
  shortcutsHelper: null as ShortcutsHelper | null,
  processingHelper: null as ProcessingHelper | null,

  // View and state management
  view: "queue" as "queue" | "solutions" | "debug",
  problemInfo: null as any,
  hasDebugged: false,

  // Processing events
  PROCESSING_EVENTS: {
    UNAUTHORIZED: "processing-unauthorized",
    NO_SCREENSHOTS: "processing-no-screenshots",
    OUT_OF_CREDITS: "out-of-credits",
    API_KEY_INVALID: "api-key-invalid",
    INITIAL_START: "initial-start",
    PROBLEM_EXTRACTED: "problem-extracted",
    SOLUTION_SUCCESS: "solution-success",
    INITIAL_SOLUTION_ERROR: "solution-error",
    DEBUG_START: "debug-start",
    DEBUG_SUCCESS: "debug-success",
    DEBUG_ERROR: "debug-error"
  } as const
}

// Add interfaces for helper classes
export interface IProcessingHelperDeps {
  getScreenshotHelper: () => ScreenshotHelper | null
  getMainWindow: () => BrowserWindow | null
  getView: () => "queue" | "solutions" | "debug"
  setView: (view: "queue" | "solutions" | "debug") => void
  getProblemInfo: () => any
  setProblemInfo: (info: any) => void
  getScreenshotQueue: () => string[]
  getExtraScreenshotQueue: () => string[]
  clearQueues: () => void
  takeScreenshot: () => Promise<string>
  getImagePreview: (filepath: string) => Promise<string>
  deleteScreenshot: (
    path: string
  ) => Promise<{ success: boolean; error?: string }>
  setHasDebugged: (value: boolean) => void
  getHasDebugged: () => boolean
  PROCESSING_EVENTS: typeof state.PROCESSING_EVENTS
  /** A screenshot answer starts (it replaces a live answer on screen). */
  onAnswerStart?: () => void
}

export interface IShortcutsHelperDeps {
  getMainWindow: () => BrowserWindow | null
  takeScreenshot: () => Promise<string>
  getImagePreview: (filepath: string) => Promise<string>
  processingHelper: ProcessingHelper | null
  clearQueues: () => void
  setView: (view: "queue" | "solutions" | "debug") => void
  isVisible: () => boolean
  toggleMainWindow: () => void
  moveWindowLeft: () => void
  moveWindowRight: () => void
  moveWindowUp: () => void
  moveWindowDown: () => void
  /** Scrolls a long answer inside the window; never moves the window. */
  scrollAnswer: (dir: 1 | -1) => void
  getView: () => "queue" | "solutions" | "debug"
  getScreenshotQueue: () => string[]
  getExtraScreenshotQueue: () => string[]
  /** Re-fit the window to the page, e.g. after the text size changed. */
  refreshWindowSize: () => void
}

export interface IIpcHandlerDeps {
  getMainWindow: () => BrowserWindow | null
  setWindowDimensions: (width: number, height: number) => void
  getScreenshotQueue: () => string[]
  getExtraScreenshotQueue: () => string[]
  deleteScreenshot: (
    path: string
  ) => Promise<{ success: boolean; error?: string }>
  getImagePreview: (filepath: string) => Promise<string>
  processingHelper: ProcessingHelper | null
  PROCESSING_EVENTS: typeof state.PROCESSING_EVENTS
  takeScreenshot: () => Promise<string>
  getView: () => "queue" | "solutions" | "debug"
  toggleMainWindow: () => void
  clearQueues: () => void
  setView: (view: "queue" | "solutions" | "debug") => void
  moveWindowLeft: () => void
  moveWindowRight: () => void
  moveWindowUp: () => void
  moveWindowDown: () => void
}

// Initialize helpers
function initializeHelpers() {
  state.screenshotHelper = new ScreenshotHelper(state.view)
  state.screenshotHelper.setWindowProvider(() => state.mainWindow)
  state.processingHelper = new ProcessingHelper({
    getScreenshotHelper,
    getMainWindow,
    getView,
    setView,
    getProblemInfo,
    setProblemInfo,
    getScreenshotQueue,
    getExtraScreenshotQueue,
    clearQueues,
    takeScreenshot,
    getImagePreview,
    deleteScreenshot,
    setHasDebugged,
    getHasDebugged,
    PROCESSING_EVENTS: state.PROCESSING_EVENTS,
    onAnswerStart: () => clearLiveAnswers()
  } as IProcessingHelperDeps)
  state.shortcutsHelper = new ShortcutsHelper({
    getMainWindow,
    takeScreenshot,
    getImagePreview,
    processingHelper: state.processingHelper,
    clearQueues,
    setView,
    isVisible: () => state.isWindowVisible,
    toggleMainWindow,
    moveWindowLeft: () =>
      moveWindowHorizontal((x) =>
        Math.max(-(state.windowSize?.width || 0) / 2, x - state.step)
      ),
    moveWindowRight: () =>
      moveWindowHorizontal((x) =>
        Math.min(
          state.screenWidth - (state.windowSize?.width || 0) / 2,
          x + state.step
        )
      ),
    moveWindowUp: () => moveWindowVertical((y) => y - state.step),
    moveWindowDown: () => moveWindowVertical((y) => y + state.step),
    scrollAnswer: (dir) => void scrollAnswer(dir),
    getView,
    getScreenshotQueue,
    getExtraScreenshotQueue,
    refreshWindowSize: () => applyWindowSize()
  } as IShortcutsHelperDeps)
}

// Auth callback handler

// Register the legion-assistant protocol
if (process.platform === "darwin") {
  app.setAsDefaultProtocolClient("legion-assistant")
} else {
  app.setAsDefaultProtocolClient("legion-assistant", process.execPath, [
    path.resolve(process.argv[1] || "")
  ])
}

// Handle the protocol. In this case, we choose to show an Error Box.
if (process.defaultApp && process.argv.length >= 2) {
  app.setAsDefaultProtocolClient("legion-assistant", process.execPath, [
    path.resolve(process.argv[1])
  ])
}

// Force Single Instance Lock
const gotTheLock = app.requestSingleInstanceLock()

if (!gotTheLock) {
  app.quit()
} else {
  app.on("second-instance", (event, commandLine) => {
    // Someone tried to run a second instance, we should focus our window.
    if (state.mainWindow) {
      if (state.mainWindow.isMinimized()) state.mainWindow.restore()
      state.mainWindow.focus()

      // Protocol handler removed - no longer using auth callbacks
    }
  })
}

// Auth callback removed as we no longer use Supabase authentication

// Window management functions
async function createWindow(): Promise<void> {
  if (state.mainWindow) {
    if (state.mainWindow.isMinimized()) state.mainWindow.restore()
    state.mainWindow.focus()
    return
  }

  const primaryDisplay = screen.getPrimaryDisplay()
  const workArea = primaryDisplay.workAreaSize
  state.screenWidth = workArea.width
  state.screenHeight = workArea.height
  state.step = 60
  state.currentY = 50

  const windowSettings: Electron.BrowserWindowConstructorOptions = {
    width: 800,
    height: 600,
    minWidth: 750,
    minHeight: 550,
    x: state.currentX,
    y: 50,
    alwaysOnTop: true,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      preload: isDev
        ? path.join(__dirname, "../dist-electron/preload.js")
        : path.join(__dirname, "preload.js"),
      scrollBounce: true
    },
    show: true,
    frame: false,
    transparent: true,
    fullscreenable: false,
    hasShadow: false,
    opacity: 1.0,  // Start with full opacity
    backgroundColor: "#00000000",
    focusable: true,
    skipTaskbar: true,
    type: "panel",
    paintWhenInitiallyHidden: true,
    titleBarStyle: "hidden",
    enableLargerThanScreen: true,
    movable: true,
    // The app sizes the window itself; resize edges would also change the mouse cursor on screen shares.
    resizable: false,
    // Windows: no resize border at all (its cursors would show), no frame animations.
    thickFrame: false
  }

  state.mainWindow = new BrowserWindow(windowSettings)
  // Minimized from the login screen it sat in the taskbar; back on screen it leaves it again.
  state.mainWindow.on("restore", () => state.mainWindow?.setSkipTaskbar(true))

  // Add more detailed logging for window events
  state.mainWindow.webContents.on("did-finish-load", () => {
    console.log("Window finished loading")
    // The member's text size (Ctrl+Alt + / -) survives restarts.
    const zoomLevel = Number(configHelper.loadConfig().zoomLevel) || 0
    state.mainWindow?.webContents.setZoomLevel(Math.max(-3, Math.min(4, zoomLevel)))
    // Re-validate the saved session and membership in the background.
    if (configHelper.hasApiKey()) {
      authHelper.getAccount().catch((err) => console.error("Session check failed:", err))
    }
  })
  state.mainWindow.webContents.on(
    "did-fail-load",
    async (event, errorCode, errorDescription) => {
      console.error("Window failed to load:", errorCode, errorDescription)
      if (isDev) {
        // In development, retry loading after a short delay
        console.log("Retrying to load development server...")
        setTimeout(() => {
          state.mainWindow?.loadURL("http://localhost:54321").catch((error) => {
            console.error("Failed to load dev server on retry:", error)
          })
        }, 1000)
      }
    }
  )

  if (isDev) {
    // In development, load from the dev server
    console.log("Loading from development server: http://localhost:54321")
    state.mainWindow.loadURL("http://localhost:54321").catch((error) => {
      console.error("Failed to load dev server, falling back to local file:", error)
      // Fallback to local file if dev server is not available
      const indexPath = path.join(__dirname, "../dist/index.html")
      console.log("Falling back to:", indexPath)
      if (fs.existsSync(indexPath)) {
        state.mainWindow.loadFile(indexPath)
      } else {
        console.error("Could not find index.html in dist folder")
      }
    })
  } else {
    // In production, load from the built files
    const indexPath = path.join(__dirname, "../dist/index.html")
    console.log("Loading production build:", indexPath)
    
    if (fs.existsSync(indexPath)) {
      state.mainWindow.loadFile(indexPath)
    } else {
      console.error("Could not find index.html in dist folder")
    }
  }

  // Configure window behavior
  state.mainWindow.webContents.setZoomFactor(1)
  if (isDev) {
    state.mainWindow.webContents.openDevTools()
  }
  // Links that would open a new window go to the member's browser instead; nothing opens inside the app.
  state.mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    void openInBrowser(url)
    return { action: "deny" }
  })

  // Enhanced screen capture resistance
  state.mainWindow.setContentProtection(true)

  state.mainWindow.setVisibleOnAllWorkspaces(true, {
    visibleOnFullScreen: true
  })
  state.mainWindow.setAlwaysOnTop(true, "screen-saver", 1)

  // Additional screen capture resistance settings
  if (process.platform === "darwin") {
    // Prevent window from being captured in screenshots
    state.mainWindow.setHiddenInMissionControl(true)
    state.mainWindow.setWindowButtonVisibility(false)
    state.mainWindow.setBackgroundColor("#00000000")

    // Prevent window from being included in window switcher
    state.mainWindow.setSkipTaskbar(true)

    // Disable window shadow
    state.mainWindow.setHasShadow(false)
  }

  // Prevent the window from being captured by screen recording
  state.mainWindow.webContents.setBackgroundThrottling(false)
  state.mainWindow.webContents.setFrameRate(60)

  // Set up window listeners
  state.mainWindow.on("move", handleWindowMove)
  state.mainWindow.on("resize", handleWindowResize)
  state.mainWindow.on("closed", handleWindowClosed)

  // Initialize window state
  const bounds = state.mainWindow.getBounds()
  state.windowPosition = { x: bounds.x, y: bounds.y }
  state.windowSize = { width: bounds.width, height: bounds.height }
  state.currentX = bounds.x
  state.currentY = bounds.y
  state.isWindowVisible = true
  
  // The window itself is never faded (that faded the text too). Panel transparency is a setting
  // the page applies to its backgrounds only (Settings → Look).
  state.mainWindow.showInactive()
  state.mainWindow.setOpacity(1)
  state.isWindowVisible = true
}

function handleWindowMove(): void {
  if (!state.mainWindow) return
  const bounds = state.mainWindow.getBounds()
  state.windowPosition = { x: bounds.x, y: bounds.y }
  state.currentX = bounds.x
  state.currentY = bounds.y
}

function handleWindowResize(): void {
  if (!state.mainWindow) return
  const bounds = state.mainWindow.getBounds()
  state.windowSize = { width: bounds.width, height: bounds.height }
}

function handleWindowClosed(): void {
  state.mainWindow = null
  state.isWindowVisible = false
  state.windowPosition = null
  state.windowSize = null
}

// Window visibility functions
function hideMainWindow(): void {
  if (!state.mainWindow?.isDestroyed()) {
    const bounds = state.mainWindow.getBounds();
    state.windowPosition = { x: bounds.x, y: bounds.y };
    state.windowSize = { width: bounds.width, height: bounds.height };
    state.mainWindow.setIgnoreMouseEvents(true, { forward: true });
    state.mainWindow.setOpacity(0);
    state.isWindowVisible = false;
    console.log('Window hidden, opacity set to 0');
  }
}

function showMainWindow(): void {
  if (!state.mainWindow?.isDestroyed()) {
    if (state.mainWindow.isMinimized()) state.mainWindow.restore()
    if (state.windowPosition && state.windowSize) {
      state.mainWindow.setBounds({
        ...state.windowPosition,
        ...state.windowSize
      });
    }
    state.mainWindow.setIgnoreMouseEvents(false);
    state.mainWindow.setAlwaysOnTop(true, "screen-saver", 1);
    state.mainWindow.setVisibleOnAllWorkspaces(true, {
      visibleOnFullScreen: true
    });
    state.mainWindow.setContentProtection(true);
    state.mainWindow.setOpacity(0); // Set opacity to 0 before showing
    state.mainWindow.showInactive(); // Use showInactive instead of show+focus
    state.mainWindow.setOpacity(1); // Then set opacity to 1 after showing
    state.isWindowVisible = true;
    console.log('Window shown with showInactive(), opacity set to 1');
  }
}

function toggleMainWindow(): void {
  console.log(`Toggling window. Current state: ${state.isWindowVisible ? 'visible' : 'hidden'}`);
  if (state.isWindowVisible) {
    hideMainWindow();
  } else {
    showMainWindow();
  }
}

// Window movement functions
function moveWindowHorizontal(updateFn: (x: number) => number): void {
  if (!state.mainWindow) return
  state.currentX = updateFn(state.currentX)
  state.mainWindow.setPosition(
    Math.round(state.currentX),
    Math.round(state.currentY)
  )
}

async function scrollAnswer(dir: 1 | -1): Promise<void> {
  const win = state.mainWindow
  if (!win || win.isDestroyed()) return
  try {
    await win.webContents.executeJavaScript(`typeof window.__legionScroll === "function" && window.__legionScroll(${dir})`, true)
  } catch {
    /* page not ready */
  }
}

function moveWindowVertical(updateFn: (y: number) => number): void {
  if (!state.mainWindow) return

  const newY = updateFn(state.currentY)
  // Allow window to go 2/3 off screen in either direction
  const maxUpLimit = (-(state.windowSize?.height || 0) * 2) / 3
  const maxDownLimit =
    state.screenHeight + ((state.windowSize?.height || 0) * 2) / 3

  // Log the current state and limits
  console.log({
    newY,
    maxUpLimit,
    maxDownLimit,
    screenHeight: state.screenHeight,
    windowHeight: state.windowSize?.height,
    currentY: state.currentY
  })

  // Only update if within bounds
  if (newY >= maxUpLimit && newY <= maxDownLimit) {
    state.currentY = newY
    state.mainWindow.setPosition(
      Math.round(state.currentX),
      Math.round(state.currentY)
    )
    applyWindowSize()
  }
}

// Window dimension functions
// The window is sized to fit the page (queue/solutions) plus the live panel above it.
const contentSize = { width: 0, height: 0 }
const livePanelSize = { width: 0, height: 0 }

function applyWindowSize(): void {
  const win = state.mainWindow
  if (!win || win.isDestroyed()) return
  // The page reports its size in CSS pixels; with bigger text (zoom) the window needs proportionally more.
  const zoom = win.webContents.getZoomFactor() || 1
  const width = Math.ceil(Math.max(contentSize.width, livePanelSize.width) * zoom)
  const height = Math.ceil((contentSize.height + livePanelSize.height) * zoom)
  if (!width || !height) return
  const [currentX, currentY] = win.getPosition()
  const display = screen.getDisplayMatching(win.getBounds())
  const area = display.workArea
  const maxWidth = Math.floor(area.width * 0.5)

  win.setBounds({
    x: Math.min(currentX, area.x + area.width - maxWidth),
    y: currentY,
    width: Math.min(width + 32, maxWidth),
    // Long solutions scroll inside the window instead of running off the screen.
    height: fitHeight(height, currentY, area)
  })
}

function setWindowDimensions(width: number, height: number): void {
  contentSize.width = width
  contentSize.height = height
  applyWindowSize()
}

// Keyboard shortcuts (Settings → Keyboard shortcuts)
function broadcastShortcuts(): void {
  const list = state.shortcutsHelper?.list()
  if (!list) return
  // The overlay's hints and the Settings window both show them.
  for (const w of BrowserWindow.getAllWindows()) if (!w.isDestroyed()) w.webContents.send("shortcuts-changed", list)
}
ipcMain.handle("shortcuts:get", () => state.shortcutsHelper?.list() ?? null)
ipcMain.handle("shortcuts:set", (_event, id: unknown, accelerator: unknown) => {
  if (!state.shortcutsHelper || typeof id !== "string" || typeof accelerator !== "string") {
    return { ok: false, error: "Couldn't save that." }
  }
  const result = state.shortcutsHelper.set(id, accelerator.slice(0, 60))
  broadcastShortcuts()
  return result
})
ipcMain.handle("shortcuts:reset", () => {
  const list = state.shortcutsHelper?.resetAll() ?? null
  broadcastShortcuts()
  return list
})
ipcMain.handle("shortcuts:pause", () => {
  state.shortcutsHelper?.pause()
  return true
})
ipcMain.handle("shortcuts:resume", () => {
  state.shortcutsHelper?.resume()
  return true
})

// Settings live in their own window: never on top of an answer, focusable for recording keys,
// hidden from screen sharing like the overlay, and above it.
let settingsWindow: BrowserWindow | null = null

function loadPage(win: BrowserWindow, hash?: string): void {
  if (isDev) {
    win.loadURL(`http://localhost:54321/${hash ? `#${hash}` : ""}`).catch((err) => console.error("Failed to load page:", err))
  } else {
    win.loadFile(path.join(__dirname, "../dist/index.html"), hash ? { hash } : undefined).catch((err) =>
      console.error("Failed to load page:", err)
    )
  }
}

function openSettingsWindow(): void {
  if (settingsWindow && !settingsWindow.isDestroyed()) {
    settingsWindow.show()
    settingsWindow.focus()
    return
  }
  const near = state.mainWindow && !state.mainWindow.isDestroyed() ? state.mainWindow.getBounds() : screen.getPrimaryDisplay().bounds
  const area = screen.getDisplayMatching(near).workArea
  const width = Math.min(640, area.width - 40)
  const height = Math.min(860, area.height - 40)
  settingsWindow = new BrowserWindow({
    width,
    height,
    x: Math.round(area.x + (area.width - width) / 2),
    y: Math.round(area.y + (area.height - height) / 2),
    title: "Settings",
    backgroundColor: windowBackground(getAppearance().resolved),
    autoHideMenuBar: true,
    show: false,
    // Fixed size: resize edges change the mouse cursor, and the cursor does show in screen shares.
    resizable: false,
    maximizable: false,
    minimizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      preload: isDev ? path.join(__dirname, "../dist-electron/preload.js") : path.join(__dirname, "preload.js")
    }
  })
  const win = settingsWindow
  win.setMenu(null)
  win.setContentProtection(true)
  win.setAlwaysOnTop(true, "screen-saver", 2)
  win.webContents.setWindowOpenHandler(({ url }) => {
    void openInBrowser(url)
    return { action: "deny" }
  })
  win.once("ready-to-show", () => {
    win.show()
    win.focus()
  })
  win.on("closed", () => {
    settingsWindow = null
    // Never leave the shortcuts paused if the window closes while a key is being recorded.
    state.shortcutsHelper?.resume()
    // Settings may have changed: let the overlay pick them up.
    if (state.mainWindow && !state.mainWindow.isDestroyed()) state.mainWindow.webContents.send("settings-closed")
  })
  loadPage(win, "settings")
}

// The log file: open it, or copy its newest lines to send them.
ipcMain.handle("logs:open", async () => {
  const file = logFilePath()
  if (!file) return { ok: false, error: "There's no log file." }
  const err = await shell.openPath(file)
  return err ? { ok: false, error: err } : { ok: true, path: file }
})
ipcMain.handle("logs:copy", () => {
  const text = logTail()
  if (!text) return { ok: false, error: "The log is empty." }
  clipboard.writeText(text)
  return { ok: true, lines: text.split("\n").length, path: logFilePath() }
})

// "Answer that" with nothing heard yet: answer what's on the screen.
ipcMain.handle("solve-screen", async () => {
  await state.shortcutsHelper?.solve()
  return { success: true }
})

ipcMain.handle("open-settings-portal", () => {
  openSettingsWindow()
  return { success: true }
})
ipcMain.handle("settings:close", (event) => {
  const win = BrowserWindow.fromWebContents(event.sender)
  if (win && win === settingsWindow) win.close()
  return true
})

// The login screen can be minimized to the taskbar (the overlay is normally kept out of it).
ipcMain.handle("window:minimize", () => {
  const win = state.mainWindow
  if (!win || win.isDestroyed()) return false
  win.setSkipTaskbar(false)
  win.minimize()
  return true
})

ipcMain.on("live-panel-size", (_event, size: { width: number; height: number }) => {
  livePanelSize.width = Number(size?.width) || 0
  livePanelSize.height = Number(size?.height) || 0
  applyWindowSize()
})

// Environment setup
function loadEnvVariables() {
  if (isDev) {
    console.log("Loading env variables from:", path.join(process.cwd(), ".env"))
    dotenv.config({ path: path.join(process.cwd(), ".env") })
  } else {
    console.log(
      "Loading env variables from:",
      path.join(process.resourcesPath, ".env")
    )
    dotenv.config({ path: path.join(process.resourcesPath, ".env") })
  }
  console.log("Environment variables loaded for open-source version")
}

// Initialize application
async function initializeApp() {
  try {
    // Before anything talks to the server: every request carries the app version, and an app the server
    // no longer supports shows a "please update" screen.
    initVersionGate()

    // Set custom cache directory to prevent permission issues
    const appDataPath = path.join(app.getPath('appData'), 'legion-interview-assistant')
    const sessionPath = path.join(appDataPath, 'session')
    const tempPath = path.join(appDataPath, 'temp')
    const cachePath = path.join(appDataPath, 'cache')
    
    // Create directories if they don't exist
    for (const dir of [appDataPath, sessionPath, tempPath, cachePath]) {
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true })
      }
    }
    
    app.setPath('userData', appDataPath)
    app.setPath('sessionData', sessionPath)
    // Log file in the same folder (…\legion-interview-assistant\logs\main.log).
    app.setAppLogsPath(path.join(appDataPath, 'logs'))
    startLogFile()      
    app.setPath('temp', tempPath)
    app.setPath('cache', cachePath)
      
    loadEnvVariables()
    
    // Ensure a configuration file exists
    if (!configHelper.hasApiKey()) {
      console.log("No API key found in configuration. User will need to set up.")
    }
    
    initializeHelpers()
    initAppearance()
    // A window painted before its page (Settings) takes the scheme's background, so it doesn't flash.
    onAppearanceChange((a) => {
      if (settingsWindow && !settingsWindow.isDestroyed()) settingsWindow.setBackgroundColor(windowBackground(a.resolved))
    })

    // Live mode (real-time transcription + answer suggestions)
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const WebSocketImpl = require("ws")
    // Prep packs and interview history live encrypted on this computer only.
    const cipher = safeStorageCipher(safeStorage)
    const userData = app.getPath("userData")
    const prepManager = new PrepManager(new EncryptedStore(path.join(userData, "prep"), cipher), {
      assist: async (body) => {
        const token = configHelper.loadConfig().sessionToken
        if (!token) throw new Error("Please log in again.")
        return postAssistJson(body, {
          apiUrl: apiUrl(),
          token,
          inspect: (status, text) => authHelper.inspectResponse(status, text)
        })
      }
    })
    const sessionStore = new SessionStore(new EncryptedStore(path.join(userData, "sessions"), cipher))
    try {
      const days = configHelper.loadConfig().historyRetentionDays
      if (days > 0) sessionStore.cleanup(days)
    } catch (err) {
      console.warn("History clean-up failed:", err)
    }

    const liveHelper = new LiveHelper({
      send: (liveState) => {
        if (state.mainWindow && !state.mainWindow.isDestroyed()) {
          state.mainWindow.webContents.send("live-state", liveState)
        }
      },
      getProblemContext: () => problemContext(state.problemInfo),
      screenshotAnswerShown: () => state.view !== "queue",
      hideScreenshotAnswer,
      createSocket: (url, headers) => new WebSocketImpl(url, { headers }) as WSLike,
      screen: new ScreenContext(createScreenCapture(getMainWindow)),
      prep: prepManager,
      sessions: sessionStore
    })
    enableSystemAudioCapture()
    clearLiveAnswers = () => liveHelper.clearAnswers()
    registerLiveIpc({ live: liveHelper, prep: prepManager, sessions: sessionStore, getMainWindow })
    void liveHelper.refreshAccount()

    // When the server says this device has lost access (subscription ended,
    // logged in on too many devices), send the member back to the login screen.
    authHelper.on("auth-required", (message: string) => {
      liveHelper.stop()
      if (settingsWindow && !settingsWindow.isDestroyed()) settingsWindow.close()
      state.mainWindow?.webContents.send("auth-required", message)
    })
    versionGate.on("required", () => {
      liveHelper.stop()
      if (settingsWindow && !settingsWindow.isDestroyed()) settingsWindow.close()
    })

    initializeIpcHandlers({
      getMainWindow,
      setWindowDimensions,
      getScreenshotQueue,
      getExtraScreenshotQueue,
      deleteScreenshot,
      getImagePreview,
      processingHelper: state.processingHelper,
      PROCESSING_EVENTS: state.PROCESSING_EVENTS,
      takeScreenshot,
      getView,
      toggleMainWindow,
      clearQueues,
      setView,
      moveWindowLeft: () =>
        moveWindowHorizontal((x) =>
          Math.max(-(state.windowSize?.width || 0) / 2, x - state.step)
        ),
      moveWindowRight: () =>
        moveWindowHorizontal((x) =>
          Math.min(
            state.screenWidth - (state.windowSize?.width || 0) / 2,
            x + state.step
          )
        ),
      moveWindowUp: () => moveWindowVertical((y) => y - state.step),
      moveWindowDown: () => moveWindowVertical((y) => y + state.step)
    })
    await createWindow()
    state.shortcutsHelper?.registerGlobalShortcuts()

    // Updates from the public app repo's GitHub Releases (Settings shows the status).
    initAutoUpdater()
    console.log(
      "Auto-updater initialized in",
      isDev ? "development" : "production",
      "mode"
    )
  } catch (error) {
    console.error("Failed to initialize application:", error)
    app.quit()
  }
}

// Auth callback handling removed - no longer needed
app.on("open-url", (event, url) => {
  console.log("open-url event received:", url)
  event.preventDefault()
})

// Handle second instance (removed auth callback handling)
app.on("second-instance", (event, commandLine) => {
  console.log("second-instance event received:", commandLine)
  
  // Focus or create the main window
  if (!state.mainWindow) {
    createWindow()
  } else {
    if (state.mainWindow.isMinimized()) state.mainWindow.restore()
    state.mainWindow.focus()
  }
})

// Prevent multiple instances of the app
if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") {
      app.quit()
      state.mainWindow = null
    }
  })
}

app.on("activate", () => {
  if (BrowserWindow.getAllWindows().length === 0) {
    createWindow()
  }
})

// State getter/setter functions
function getMainWindow(): BrowserWindow | null {
  return state.mainWindow
}

function getView(): "queue" | "solutions" | "debug" {
  return state.view
}

function setView(view: "queue" | "solutions" | "debug"): void {
  state.view = view
  state.screenshotHelper?.setView(view)
}

function getScreenshotHelper(): ScreenshotHelper | null {
  return state.screenshotHelper
}

function getProblemInfo(): any {
  return state.problemInfo
}

function setProblemInfo(problemInfo: any): void {
  state.problemInfo = problemInfo
}

function getScreenshotQueue(): string[] {
  return state.screenshotHelper?.getScreenshotQueue() || []
}

function getExtraScreenshotQueue(): string[] {
  return state.screenshotHelper?.getExtraScreenshotQueue() || []
}

/** Clears live mode's answers on screen (not the transcript); set once live mode is ready. */
let clearLiveAnswers: () => void = () => {}

/** "Start over": screenshots, the screenshot answer and the live answer all go; live mode keeps listening. */
function clearQueues(): void {
  state.screenshotHelper?.clearQueues()
  state.problemInfo = null
  setView("queue")
  clearLiveAnswers()
}

/**
 * "Answer that" or a smart answer while a screenshot answer is on screen: the screenshots and that answer
 * leave the screen. The problem they showed stays known to live answers until "Start over".
 */
function hideScreenshotAnswer(): void {
  const shots = state.screenshotHelper?.getScreenshotQueue().length ?? 0
  const extra = state.screenshotHelper?.getExtraScreenshotQueue().length ?? 0
  if (state.view === "queue" && shots === 0 && extra === 0) return
  state.processingHelper?.cancelOngoingRequests()
  state.screenshotHelper?.clearQueues()
  setView("queue")
  if (state.mainWindow && !state.mainWindow.isDestroyed()) state.mainWindow.webContents.send("reset-view")
}

async function takeScreenshot(): Promise<string> {
  if (!state.mainWindow) throw new Error("No main window available")
  return (
    state.screenshotHelper?.takeScreenshot(
      () => hideMainWindow(),
      () => showMainWindow()
    ) || ""
  )
}

async function getImagePreview(filepath: string): Promise<string> {
  return state.screenshotHelper?.getImagePreview(filepath) || ""
}

async function deleteScreenshot(
  path: string
): Promise<{ success: boolean; error?: string }> {
  return (
    state.screenshotHelper?.deleteScreenshot(path) || {
      success: false,
      error: "Screenshot helper not initialized"
    }
  )
}

function setHasDebugged(value: boolean): void {
  state.hasDebugged = value
}

function getHasDebugged(): boolean {
  return state.hasDebugged
}

// Export state and functions for other modules
export {
  state,
  createWindow,
  hideMainWindow,
  showMainWindow,
  toggleMainWindow,
  setWindowDimensions,
  moveWindowHorizontal,
  moveWindowVertical,
  getMainWindow,
  getView,
  setView,
  getScreenshotHelper,
  getProblemInfo,
  setProblemInfo,
  getScreenshotQueue,
  getExtraScreenshotQueue,
  clearQueues,
  takeScreenshot,
  getImagePreview,
  deleteScreenshot,
  setHasDebugged,
  getHasDebugged
}

app.whenReady().then(initializeApp)
