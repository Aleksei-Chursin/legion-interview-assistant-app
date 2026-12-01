console.log("Preload script starting...")
import { contextBridge, ipcRenderer } from "electron"

export const PROCESSING_EVENTS = {
  //global states
  UNAUTHORIZED: "procesing-unauthorized",
  NO_SCREENSHOTS: "processing-no-screenshots",
  OUT_OF_CREDITS: "out-of-credits",
  API_KEY_INVALID: "api-key-invalid",

  //states for generating the initial solution
  INITIAL_START: "initial-start",
  PROBLEM_EXTRACTED: "problem-extracted",
  SOLUTION_SUCCESS: "solution-success",
  INITIAL_SOLUTION_ERROR: "solution-error",
  RESET: "reset",

  //states for processing the debugging
  DEBUG_START: "debug-start",
  DEBUG_SUCCESS: "debug-success",
  DEBUG_ERROR: "debug-error"
} as const

// At the top of the file
console.log("Preload script is running")

const electronAPI = {
  // Original methods
  openSubscriptionPortal: async (authData: { id: string; email: string }) => {
    return ipcRenderer.invoke("open-subscription-portal", authData)
  },
  openSettingsPortal: () => ipcRenderer.invoke("open-settings-portal"),
  updateContentDimensions: (dimensions: { width: number; height: number }) =>
    ipcRenderer.invoke("update-content-dimensions", dimensions),
  clearStore: () => ipcRenderer.invoke("clear-store"),
  getScreenshots: () => ipcRenderer.invoke("get-screenshots"),
  deleteScreenshot: (path: string) =>
    ipcRenderer.invoke("delete-screenshot", path),
  toggleMainWindow: async () => {
    console.log("toggleMainWindow called from preload")
    try {
      const result = await ipcRenderer.invoke("toggle-window")
      console.log("toggle-window result:", result)
      return result
    } catch (error) {
      console.error("Error in toggleMainWindow:", error)
      throw error
    }
  },
  // Event listeners
  onScreenshotTaken: (
    callback: (data: { path: string; preview: string }) => void
  ) => {
    const subscription = (_: any, data: { path: string; preview: string }) =>
      callback(data)
    ipcRenderer.on("screenshot-taken", subscription)
    return () => {
      ipcRenderer.removeListener("screenshot-taken", subscription)
    }
  },
  onResetView: (callback: () => void) => {
    const subscription = () => callback()
    ipcRenderer.on("reset-view", subscription)
    return () => {
      ipcRenderer.removeListener("reset-view", subscription)
    }
  },
  onSolutionStart: (callback: () => void) => {
    const subscription = () => callback()
    ipcRenderer.on(PROCESSING_EVENTS.INITIAL_START, subscription)
    return () => {
      ipcRenderer.removeListener(PROCESSING_EVENTS.INITIAL_START, subscription)
    }
  },
  onDebugStart: (callback: () => void) => {
    const subscription = () => callback()
    ipcRenderer.on(PROCESSING_EVENTS.DEBUG_START, subscription)
    return () => {
      ipcRenderer.removeListener(PROCESSING_EVENTS.DEBUG_START, subscription)
    }
  },
  onDebugSuccess: (callback: (data: any) => void) => {
    ipcRenderer.on("debug-success", (_event, data) => callback(data))
    return () => {
      ipcRenderer.removeListener("debug-success", (_event, data) =>
        callback(data)
      )
    }
  },
  onDebugError: (callback: (error: string) => void) => {
    const subscription = (_: any, error: string) => callback(error)
    ipcRenderer.on(PROCESSING_EVENTS.DEBUG_ERROR, subscription)
    return () => {
      ipcRenderer.removeListener(PROCESSING_EVENTS.DEBUG_ERROR, subscription)
    }
  },
  onSolutionError: (callback: (error: string) => void) => {
    const subscription = (_: any, error: string) => callback(error)
    ipcRenderer.on(PROCESSING_EVENTS.INITIAL_SOLUTION_ERROR, subscription)
    return () => {
      ipcRenderer.removeListener(
        PROCESSING_EVENTS.INITIAL_SOLUTION_ERROR,
        subscription
      )
    }
  },
  onProcessingNoScreenshots: (callback: () => void) => {
    const subscription = () => callback()
    ipcRenderer.on(PROCESSING_EVENTS.NO_SCREENSHOTS, subscription)
    return () => {
      ipcRenderer.removeListener(PROCESSING_EVENTS.NO_SCREENSHOTS, subscription)
    }
  },
  onOutOfCredits: (callback: () => void) => {
    const subscription = () => callback()
    ipcRenderer.on(PROCESSING_EVENTS.OUT_OF_CREDITS, subscription)
    return () => {
      ipcRenderer.removeListener(PROCESSING_EVENTS.OUT_OF_CREDITS, subscription)
    }
  },
  onProblemExtracted: (callback: (data: any) => void) => {
    const subscription = (_: any, data: any) => callback(data)
    ipcRenderer.on(PROCESSING_EVENTS.PROBLEM_EXTRACTED, subscription)
    return () => {
      ipcRenderer.removeListener(
        PROCESSING_EVENTS.PROBLEM_EXTRACTED,
        subscription
      )
    }
  },
  onSolutionSuccess: (callback: (data: any) => void) => {
    const subscription = (_: any, data: any) => callback(data)
    ipcRenderer.on(PROCESSING_EVENTS.SOLUTION_SUCCESS, subscription)
    return () => {
      ipcRenderer.removeListener(
        PROCESSING_EVENTS.SOLUTION_SUCCESS,
        subscription
      )
    }
  },
  onUnauthorized: (callback: () => void) => {
    const subscription = () => callback()
    ipcRenderer.on(PROCESSING_EVENTS.UNAUTHORIZED, subscription)
    return () => {
      ipcRenderer.removeListener(PROCESSING_EVENTS.UNAUTHORIZED, subscription)
    }
  },
  // External URL handler
  // `shell` isn't available in a sandboxed preload, so links are opened by the main process.
  openLink: (url: string) => ipcRenderer.invoke("openLink", url),
  quitApp: () => ipcRenderer.invoke("quit-app"),
  // Look: colour scheme and panel transparency
  getAppearance: () => ipcRenderer.invoke("appearance:get"),
  setAppearance: (patch: { theme?: string; transparency?: number }) => ipcRenderer.invoke("appearance:set", patch),
  onAppearanceChanged: (callback: (appearance: unknown) => void) => {
    const subscription = (_: unknown, appearance: unknown) => callback(appearance)
    ipcRenderer.on("appearance-changed", subscription)
    return () => {
      ipcRenderer.removeListener("appearance-changed", subscription)
    }
  },
  // Keyboard shortcuts (Settings)
  getShortcuts: () => ipcRenderer.invoke("shortcuts:get"),
  setShortcut: (id: string, accelerator: string) => ipcRenderer.invoke("shortcuts:set", id, accelerator),
  resetShortcuts: () => ipcRenderer.invoke("shortcuts:reset"),
  pauseShortcuts: () => ipcRenderer.invoke("shortcuts:pause"),
  resumeShortcuts: () => ipcRenderer.invoke("shortcuts:resume"),
  onShortcutsChanged: (callback: (list: unknown) => void) => {
    const subscription = (_: unknown, list: unknown) => callback(list)
    ipcRenderer.on("shortcuts-changed", subscription)
    return () => {
      ipcRenderer.removeListener("shortcuts-changed", subscription)
    }
  },
  openSettings: () => ipcRenderer.invoke("open-settings-portal"),
  solveScreen: () => ipcRenderer.invoke("solve-screen"),
  openLog: () => ipcRenderer.invoke("logs:open"),
  copyLog: () => ipcRenderer.invoke("logs:copy"),
  closeSettings: () => ipcRenderer.invoke("settings:close"),
  minimizeWindow: () => ipcRenderer.invoke("window:minimize"),
  onSettingsClosed: (callback: () => void) => {
    const subscription = () => callback()
    ipcRenderer.on("settings-closed", subscription)
    return () => {
      ipcRenderer.removeListener("settings-closed", subscription)
    }
  },
  // The solution as it's being written (screenshot flow), before SOLUTION_SUCCESS
  onSolutionPartial: (callback: (data: any) => void) => {
    const subscription = (_: any, data: any) => callback(data)
    ipcRenderer.on("solution-partial", subscription)
    return () => {
      ipcRenderer.removeListener("solution-partial", subscription)
    }
  },
  triggerScreenshot: () => ipcRenderer.invoke("trigger-screenshot"),
  triggerProcessScreenshots: () =>
    ipcRenderer.invoke("trigger-process-screenshots"),
  triggerReset: () => ipcRenderer.invoke("trigger-reset"),
  triggerMoveLeft: () => ipcRenderer.invoke("trigger-move-left"),
  triggerMoveRight: () => ipcRenderer.invoke("trigger-move-right"),
  triggerMoveUp: () => ipcRenderer.invoke("trigger-move-up"),
  triggerMoveDown: () => ipcRenderer.invoke("trigger-move-down"),
  onSubscriptionUpdated: (callback: () => void) => {
    const subscription = () => callback()
    ipcRenderer.on("subscription-updated", subscription)
    return () => {
      ipcRenderer.removeListener("subscription-updated", subscription)
    }
  },
  onSubscriptionPortalClosed: (callback: () => void) => {
    const subscription = () => callback()
    ipcRenderer.on("subscription-portal-closed", subscription)
    return () => {
      ipcRenderer.removeListener("subscription-portal-closed", subscription)
    }
  },
  onReset: (callback: () => void) => {
    const subscription = () => callback()
    ipcRenderer.on(PROCESSING_EVENTS.RESET, subscription)
    return () => {
      ipcRenderer.removeListener(PROCESSING_EVENTS.RESET, subscription)
    }
  },
  // App updates (Settings shows them; nothing pops up over the overlay)
  getUpdateStatus: () => ipcRenderer.invoke("update:status"),
  installUpdate: () => ipcRenderer.invoke("update:install"),
  openUpdateDownload: () => ipcRenderer.invoke("update:open-download"),
  // This version is no longer supported (the server's minimum version): the window shows "please update".
  getUpdateRequired: () => ipcRenderer.invoke("update:required"),
  onUpdateRequired: (callback: (info: unknown) => void) => {
    const subscription = (_: any, info: unknown) => callback(info)
    ipcRenderer.on("update-required", subscription)
    return () => {
      ipcRenderer.removeListener("update-required", subscription)
    }
  },
  onUpdateStatus: (callback: (status: unknown) => void) => {
    const subscription = (_: unknown, status: unknown) => callback(status)
    ipcRenderer.on("update-status", subscription)
    return () => {
      ipcRenderer.removeListener("update-status", subscription)
    }
  },
  decrementCredits: () => ipcRenderer.invoke("decrement-credits"),
  onCreditsUpdated: (callback: (credits: number) => void) => {
    const subscription = (_event: any, credits: number) => callback(credits)
    ipcRenderer.on("credits-updated", subscription)
    return () => {
      ipcRenderer.removeListener("credits-updated", subscription)
    }
  },
  getPlatform: () => process.platform,
  
  // New methods for OpenAI API integration
  getConfig: () => ipcRenderer.invoke("get-config"),
  updateConfig: (config: Record<string, unknown>) => ipcRenderer.invoke("update-config", config),
  onShowSettings: (callback: () => void) => {
    const subscription = () => callback()
    ipcRenderer.on("show-settings-dialog", subscription)
    return () => {
      ipcRenderer.removeListener("show-settings-dialog", subscription)
    }
  },
  checkApiKey: () => ipcRenderer.invoke("check-api-key"),

  // Legion login
  requestLoginCode: (email: string) => ipcRenderer.invoke("auth-request-code", email),
  verifyLoginCode: (email: string, code: string) =>
    ipcRenderer.invoke("auth-verify-code", email, code),
  getAccount: () => ipcRenderer.invoke("auth-get-account"),
  logout: () => ipcRenderer.invoke("auth-logout"),
  getLegionLinks: () => ipcRenderer.invoke("get-legion-links"),
  // Live mode
  livePrepare: (opts: { mic: boolean }) => ipcRenderer.invoke("live-prepare", opts),
  liveStart: (sources: string[]) => ipcRenderer.invoke("live-start", sources),
  liveStop: () => ipcRenderer.invoke("live-stop"),
  liveClear: () => ipcRenderer.invoke("live-clear"),
  liveAnswer: () => ipcRenderer.invoke("live-answer"),
  liveGetState: () => ipcRenderer.invoke("live-get-state"),
  liveSendAudio: (source: string, pcm: Int16Array) => ipcRenderer.send("live-audio", source, pcm),
  setLivePanelSize: (size: { width: number; height: number }) => ipcRenderer.send("live-panel-size", size),
  onLiveState: (callback: (state: any) => void) => {
    const subscription = (_event: any, state: any) => callback(state)
    ipcRenderer.on("live-state", subscription)
    return () => {
      ipcRenderer.removeListener("live-state", subscription)
    }
  },
  onLiveToggle: (callback: () => void) => {
    const subscription = () => callback()
    ipcRenderer.on("live-toggle", subscription)
    return () => {
      ipcRenderer.removeListener("live-toggle", subscription)
    }
  },
  onLiveAnswerShortcut: (callback: () => void) => {
    const subscription = () => callback()
    ipcRenderer.on("live-answer-shortcut", subscription)
    return () => {
      ipcRenderer.removeListener("live-answer-shortcut", subscription)
    }
  },
  onLiveDeepShortcut: (callback: () => void) => {
    const subscription = () => callback()
    ipcRenderer.on("live-deep-shortcut", subscription)
    return () => {
      ipcRenderer.removeListener("live-deep-shortcut", subscription)
    }
  },
  onLiveChatShortcut: (callback: () => void) => {
    const subscription = () => callback()
    ipcRenderer.on("live-chat-shortcut", subscription)
    return () => {
      ipcRenderer.removeListener("live-chat-shortcut", subscription)
    }
  },
  liveRefresh: () => ipcRenderer.invoke("live-refresh"),
  liveDeep: (extra?: string) => ipcRenderer.invoke("live-deep", extra),
  liveDeepCancel: () => ipcRenderer.invoke("live-deep-cancel"),
  liveAction: (kind: string) => ipcRenderer.invoke("live-action", kind),
  livePanelClose: () => ipcRenderer.invoke("live-panel-close"),
  liveChatSend: (text: string) => ipcRenderer.invoke("live-chat-send", text),
  liveChatClear: () => ipcRenderer.invoke("live-chat-clear"),
  liveFeedback: (target: unknown, rating: number) => ipcRenderer.invoke("live-feedback", target, rating),
  liveSetMode: (id: string) => ipcRenderer.invoke("live-set-mode", id),
  liveSelectRegion: () => ipcRenderer.invoke("live-select-region"),
  liveClearRegion: () => ipcRenderer.invoke("live-clear-region"),
  // Prep packs
  prepList: () => ipcRenderer.invoke("prep-list"),
  prepGet: (id: string) => ipcRenderer.invoke("prep-get", id),
  prepPickFiles: () => ipcRenderer.invoke("prep-pick-files"),
  prepCreate: (input: unknown) => ipcRenderer.invoke("prep-create", input),
  prepUpdate: (id: string, patch: unknown) => ipcRenderer.invoke("prep-update", id, patch),
  prepDelete: (id: string) => ipcRenderer.invoke("prep-delete", id),
  prepSetActive: (id: string) => ipcRenderer.invoke("prep-set-active", id),
  // Interview history
  historyList: () => ipcRenderer.invoke("history-list"),
  historyGet: (id: string) => ipcRenderer.invoke("history-get", id),
  historyDelete: (id: string) => ipcRenderer.invoke("history-delete", id),
  historyDeleteAll: () => ipcRenderer.invoke("history-delete-all"),
  historyExport: (id: string) => ipcRenderer.invoke("history-export", id),
  historyDebrief: (id: string) => ipcRenderer.invoke("history-debrief", id),
  historyShare: (id: string) => ipcRenderer.invoke("history-share", id),
  onAuthRequired: (callback: (message: string) => void) => {
    const subscription = (_event: any, message: string) => callback(message)
    ipcRenderer.on("auth-required", subscription)
    return () => {
      ipcRenderer.removeListener("auth-required", subscription)
    }
  },
  openExternal: (url: string) => ipcRenderer.invoke("openLink", url),
  onApiKeyInvalid: (callback: () => void) => {
    const subscription = () => callback()
    ipcRenderer.on(PROCESSING_EVENTS.API_KEY_INVALID, subscription)
    return () => {
      ipcRenderer.removeListener(PROCESSING_EVENTS.API_KEY_INVALID, subscription)
    }
  },
  removeListener: (eventName: string, callback: (...args: any[]) => void) => {
    ipcRenderer.removeListener(eventName, callback)
  },
  onDeleteLastScreenshot: (callback: () => void) => {
    const subscription = () => callback()
    ipcRenderer.on("delete-last-screenshot", subscription)
    return () => {
      ipcRenderer.removeListener("delete-last-screenshot", subscription)
    }
  },
  deleteLastScreenshot: () => ipcRenderer.invoke("delete-last-screenshot")
}

// Before exposing the API
console.log(
  "About to expose electronAPI with methods:",
  Object.keys(electronAPI)
)

// Expose the API
contextBridge.exposeInMainWorld("electronAPI", electronAPI)

console.log("electronAPI exposed to window")

// Add this focus restoration handler
ipcRenderer.on("restore-focus", () => {
  // Try to focus the active element if it exists
  const activeElement = document.activeElement as HTMLElement
  if (activeElement && typeof activeElement.focus === "function") {
    activeElement.focus()
  }
})

// Remove auth-callback handling - no longer needed
