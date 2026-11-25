// Checks settings the renderer asks to change before they are saved.
import { validRegion } from "./live/screenContext"

const SCREEN_POLICIES = new Set(["smart", "always", "never"])
const PROVIDERS = new Set(["openai", "gemini", "anthropic"])

/** Drops unknown or malformed values; never lets the renderer set the session token or account. */
export function cleanConfigUpdates(updates: unknown): Record<string, unknown> {
  if (!updates || typeof updates !== "object") return {}
  const u = updates as Record<string, unknown>
  const out: Record<string, unknown> = {}
  const str = (key: string, max: number) => {
    if (typeof u[key] === "string") out[key] = (u[key] as string).slice(0, max)
  }
  const bool = (key: string) => {
    if (typeof u[key] === "boolean") out[key] = u[key]
  }
  if (typeof u.apiProvider === "string" && PROVIDERS.has(u.apiProvider)) out.apiProvider = u.apiProvider
  str("extractionModel", 100)
  str("solutionModel", 100)
  str("debuggingModel", 100)
  str("language", 40)
  // Not here: opacity (the overlay no longer fades its text) and theme/transparency (they have their own handler).
  bool("liveUseMic")
  // Only ever set to true by the app (accepting the note); never back to unseen.
  if (u.liveNoticeSeen === true) out.liveNoticeSeen = true
  bool("liveAutoAnswer")
  str("liveProfile", 4000)
  str("liveNativeLanguage", 40)
  bool("livePlainEnglish")
  if (typeof u.liveScreen === "string" && SCREEN_POLICIES.has(u.liveScreen)) out.liveScreen = u.liveScreen
  if (u.liveRegion === null) out.liveRegion = null
  else if (validRegion(u.liveRegion)) {
    const { x, y, width, height } = u.liveRegion
    out.liveRegion = { x, y, width, height }
  }
  if (typeof u.livePinnedMode === "string" && /^[a-z0-9_-]{1,40}$/.test(u.livePinnedMode)) out.livePinnedMode = u.livePinnedMode
  if (typeof u.historyRetentionDays === "number" && Number.isInteger(u.historyRetentionDays)) {
    out.historyRetentionDays = Math.min(3650, Math.max(-1, u.historyRetentionDays))
  }
  bool("autoDebrief")
  if (typeof u.activePrepPack === "string" && /^[A-Za-z0-9_-]{0,60}$/.test(u.activePrepPack)) out.activePrepPack = u.activePrepPack
  if (typeof u.liveInterviewLanguage === "string" && /^(auto|[a-z]{2})$/.test(u.liveInterviewLanguage)) out.liveInterviewLanguage = u.liveInterviewLanguage
  if (typeof u.liveMicDeviceId === "string" && u.liveMicDeviceId.length <= 200) out.liveMicDeviceId = u.liveMicDeviceId
  return out
}

/** Links the app may hand to the system browser: http(s) and mailto only, never file: or custom schemes. */
export function isSafeExternalUrl(url: unknown): url is string {
  if (typeof url !== "string" || url.length > 2000) return false
  try {
    const u = new URL(url)
    return u.protocol === "https:" || u.protocol === "http:" || u.protocol === "mailto:"
  } catch {
    return false
  }
}
