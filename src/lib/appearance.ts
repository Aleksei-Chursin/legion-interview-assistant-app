// The page side of Settings → Look: puts the scheme's colours on the page and follows changes
// from the main process (Settings, the fade shortcuts, the computer switching dark/light).
import { useSyncExternalStore } from "react"
import { DEFAULT_APPEARANCE, appearanceCss, cleanThemeChoice, cleanTransparency, type Appearance } from "../../electron/appearance"

const CACHE_KEY = "legion.appearance"
let current: Appearance = DEFAULT_APPEARANCE
let solid = false
const listeners = new Set<() => void>()

function valid(a: unknown): Appearance | null {
  if (!a || typeof a !== "object") return null
  const o = a as Record<string, unknown>
  const theme = cleanThemeChoice(o.theme)
  const resolved = o.resolved === "dark" || o.resolved === "light" || o.resolved === "contrast" ? o.resolved : null
  const transparency = cleanTransparency(o.transparency)
  return theme && resolved && transparency !== null ? { theme, resolved, transparency } : null
}

export function applyAppearance(next: unknown): void {
  const a = valid(next)
  if (!a) return
  current = a
  const root = document.documentElement
  root.dataset.theme = a.resolved
  // Only backgrounds use --panel-alpha; text is never faded. The Settings window stays solid.
  root.style.setProperty("--panel-alpha", String(solid ? 1 : Math.round((1 - a.transparency) * 100) / 100))
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(a))
  } catch {
    // Storage can be unavailable; the main process sends the real value right after.
  }
  listeners.forEach((l) => l())
}

/** Call once before the first render. `solid`: ignore transparency (the Settings window). */
export function installAppearance(opts: { solid?: boolean } = {}): void {
  solid = !!opts.solid
  if (!document.getElementById("legion-appearance")) {
    const style = document.createElement("style")
    style.id = "legion-appearance"
    style.textContent = appearanceCss()
    document.head.appendChild(style)
  }
  let cached: unknown = null
  try {
    cached = JSON.parse(localStorage.getItem(CACHE_KEY) || "null")
  } catch {
    cached = null
  }
  // Last known look first (no dark flash for a light-scheme member), then the real one.
  applyAppearance(valid(cached) || current)
  const api = (window as unknown as { electronAPI?: Partial<Window["electronAPI"]> }).electronAPI
  api?.getAppearance?.().then(applyAppearance).catch(() => undefined)
  api?.onAppearanceChanged?.(applyAppearance)
}

/** The look in use now; re-renders when it changes. */
export function useAppearance(): Appearance {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb)
      return () => listeners.delete(cb)
    },
    () => current
  )
}
