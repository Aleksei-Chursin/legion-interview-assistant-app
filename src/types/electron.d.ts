type LegionLiveApiMethods = import("./legion").LegionLiveApi

export interface ElectronAPI extends LegionLiveApiMethods {
  // Original methods
  openSubscriptionPortal: (authData: {
    id: string
    email: string
  }) => Promise<{ success: boolean; error?: string }>
  updateContentDimensions: (dimensions: {
    width: number
    height: number
  }) => Promise<void>
  clearStore: () => Promise<{ success: boolean; error?: string }>
  getScreenshots: () => Promise<{
    success: boolean
    previews?: Array<{ path: string; preview: string }> | null
    error?: string
  }>
  deleteScreenshot: (
    path: string
  ) => Promise<{ success: boolean; error?: string }>
  onScreenshotTaken: (
    callback: (data: { path: string; preview: string }) => void
  ) => () => void
  onResetView: (callback: () => void) => () => void
  onSolutionStart: (callback: () => void) => () => void
  onDebugStart: (callback: () => void) => () => void
  onDebugSuccess: (callback: (data: any) => void) => () => void
  onSolutionError: (callback: (error: string) => void) => () => void
  onProcessingNoScreenshots: (callback: () => void) => () => void
  onProblemExtracted: (callback: (data: any) => void) => () => void
  onSolutionSuccess: (callback: (data: any) => void) => () => void
  onUnauthorized: (callback: () => void) => () => void
  onDebugError: (callback: (error: string) => void) => () => void
  openExternal: (url: string) => void
  toggleMainWindow: () => Promise<{ success: boolean; error?: string }>
  triggerScreenshot: () => Promise<{ success: boolean; error?: string }>
  triggerProcessScreenshots: () => Promise<{ success: boolean; error?: string }>
  triggerReset: () => Promise<{ success: boolean; error?: string }>
  triggerMoveLeft: () => Promise<{ success: boolean; error?: string }>
  triggerMoveRight: () => Promise<{ success: boolean; error?: string }>
  triggerMoveUp: () => Promise<{ success: boolean; error?: string }>
  triggerMoveDown: () => Promise<{ success: boolean; error?: string }>
  onSubscriptionUpdated: (callback: () => void) => () => void
  onSubscriptionPortalClosed: (callback: () => void) => () => void
  getUpdateStatus: () => Promise<import("../../electron/updateStatus").UpdateStatus>
  installUpdate: () => Promise<void>
  openUpdateDownload: () => Promise<{ success: boolean; error?: string }>
  onUpdateStatus: (callback: (status: import("../../electron/updateStatus").UpdateStatus) => void) => () => void
  getUpdateRequired?: () => Promise<import("../../electron/appVersion").UpdateRequired | null>
  onUpdateRequired?: (callback: (info: import("../../electron/appVersion").UpdateRequired) => void) => () => void

  decrementCredits: () => Promise<void>
  setInitialCredits: (credits: number) => Promise<void>
  onCreditsUpdated: (callback: (credits: number) => void) => () => void
  onOutOfCredits: (callback: () => void) => () => void
  openSettingsPortal: () => Promise<void>
  getPlatform: () => string
  
  // New methods for OpenAI integration
  getConfig: () => Promise<import("./legion").LegionConfig>
  updateConfig: (config: Partial<import("./legion").LegionConfig>) => Promise<any>
  checkApiKey: () => Promise<boolean>
  // Legion login
  requestLoginCode: (email: string) => Promise<{ ok: boolean; message?: string; error?: string }>
  verifyLoginCode: (email: string, code: string) => Promise<{ ok: boolean; email?: string; error?: string }>
  getAccount: () => Promise<
    | { ok: true; account: import("./legion").LegionAccount }
    | { ok: false; error: string; loggedOut?: boolean }
  >
  logout: () => Promise<{ success: boolean }>
  getLegionLinks: () => Promise<{ joinUrl: string; sourceUrl: string; version?: string; helpUrl?: string; privacyUrl?: string; termsUrl?: string }>
  // Look
  getAppearance: () => Promise<import("../../electron/appearance").Appearance>
  setAppearance: (patch: { theme?: import("../../electron/appearance").ThemeChoice; transparency?: number }) => Promise<import("../../electron/appearance").Appearance>
  onAppearanceChanged: (callback: (appearance: import("../../electron/appearance").Appearance) => void) => () => void
  onAuthRequired: (callback: (message: string) => void) => () => void
  // Live mode
  livePrepare: (opts: { mic: boolean }) => Promise<{ ok: boolean; platform: string; mic?: boolean; screen?: string }>
  liveStart: (sources: ("system" | "mic")[]) => Promise<{ ok: boolean; error?: string }>
  liveStop: () => Promise<{ ok: boolean }>
  liveClear: () => Promise<{ ok: boolean }>
  liveAnswer: () => Promise<{ ok: boolean }>
  liveGetState: () => Promise<import("./legion").LiveState>
  liveSendAudio: (source: "system" | "mic", pcm: Int16Array) => void
  setLivePanelSize: (size: { width: number; height: number }) => void
  onLiveState: (callback: (state: import("./legion").LiveState) => void) => () => void
  onLiveToggle: (callback: () => void) => () => void
  onLiveAnswerShortcut: (callback: () => void) => () => void

  openLink: (url: string) => void
  quitApp: () => Promise<void>
  onApiKeyInvalid: (callback: () => void) => () => void
  removeListener: (eventName: string, callback: (...args: any[]) => void) => void
}

declare global {
  interface Window {
    electronAPI: ElectronAPI
    electron: {
      ipcRenderer: {
        on: (channel: string, func: (...args: any[]) => void) => void
        removeListener: (
          channel: string,
          func: (...args: any[]) => void
        ) => void
      }
    }
    __CREDITS__: number
    __LANGUAGE__: string
    __IS_INITIALIZED__: boolean
    __AUTH_TOKEN__?: string | null
  }
}
