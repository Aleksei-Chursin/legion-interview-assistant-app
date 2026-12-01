/// <reference types="vite/client" />

import { ToastMessage } from "./components/ui/toast"

interface ImportMetaEnv {
  readonly VITE_SUPABASE_URL: string
  readonly VITE_SUPABASE_ANON_KEY: string
  readonly NODE_ENV: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}

type LegionLiveApiMethods = import("./types/legion").LegionLiveApi

interface ElectronAPI extends LegionLiveApiMethods {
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
  openLink: (url: string) => void
  quitApp: () => Promise<void>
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
  // App updates
  getUpdateStatus: () => Promise<import("../electron/updateStatus").UpdateStatus>
  installUpdate: () => Promise<void>
  openUpdateDownload: () => Promise<{ success: boolean; error?: string }>
  onUpdateStatus: (callback: (status: import("../electron/updateStatus").UpdateStatus) => void) => () => void
  getUpdateRequired?: () => Promise<import("../electron/appVersion").UpdateRequired | null>
  onUpdateRequired?: (callback: (info: import("../electron/appVersion").UpdateRequired) => void) => () => void
  // Legion login
  requestLoginCode: (email: string) => Promise<{ ok: boolean; message?: string; error?: string }>
  verifyLoginCode: (email: string, code: string) => Promise<{ ok: boolean; email?: string; error?: string }>
  getAccount: () => Promise<
    | { ok: true; account: import("./types/legion").LegionAccount }
    | { ok: false; error: string; loggedOut?: boolean }
  >
  logout: () => Promise<{ success: boolean }>
  getLegionLinks: () => Promise<{ joinUrl: string; sourceUrl: string; version?: string; helpUrl?: string; privacyUrl?: string; termsUrl?: string }>
  onAuthRequired: (callback: (message: string) => void) => () => void
  // Live mode
  livePrepare: (opts: { mic: boolean }) => Promise<{ ok: boolean; platform: string; mic?: boolean; screen?: string }>
  liveStart: (sources: ("system" | "mic")[]) => Promise<{ ok: boolean; error?: string }>
  liveStop: () => Promise<{ ok: boolean }>
  liveClear: () => Promise<{ ok: boolean }>
  liveAnswer: () => Promise<{ ok: boolean }>
  liveGetState: () => Promise<import("./types/legion").LiveState>
  liveSendAudio: (source: "system" | "mic", pcm: Int16Array) => void
  setLivePanelSize: (size: { width: number; height: number }) => void
  onLiveState: (callback: (state: import("./types/legion").LiveState) => void) => () => void
  onLiveToggle: (callback: () => void) => () => void
  onLiveAnswerShortcut: (callback: () => void) => () => void
}

interface Window {
  electronAPI: ElectronAPI
  electron: {
    ipcRenderer: {
      on(channel: string, func: (...args: any[]) => void): void
      removeListener(channel: string, func: (...args: any[]) => void): void
    }
  }
  __CREDITS__: number
  __LANGUAGE__: string
  __IS_INITIALIZED__: boolean
  __AUTH_TOKEN__: string
}
