// Applies the colour scheme and the panel transparency to every window and keeps them in step:
// a change in Settings, a fade shortcut, or the computer switching between dark and light.
import { BrowserWindow, nativeTheme } from "electron"
import { configHelper } from "./ConfigHelper"
import { resolveTheme, type Appearance, type ThemeChoice } from "./appearance"

const listeners: ((a: Appearance) => void)[] = []

/** Native parts (the Settings title bar, scrollbars, menus) follow the chosen scheme too. */
function syncNativeTheme(choice: ThemeChoice): void {
  const source = choice === "system" ? "system" : choice === "light" ? "light" : "dark"
  if (nativeTheme.themeSource !== source) nativeTheme.themeSource = source
}

export function getAppearance(): Appearance {
  const { theme, transparency } = configHelper.getLook()
  // Windows contrast themes show up as forced colours; macOS "Increase contrast" as high contrast.
  const flags = nativeTheme as unknown as { shouldUseHighContrastColors?: boolean; inForcedColorsMode?: boolean }
  const os = { dark: nativeTheme.shouldUseDarkColors, highContrast: flags.shouldUseHighContrastColors === true || flags.inForcedColorsMode === true }
  return { theme, transparency, resolved: resolveTheme(theme, os) }
}

function broadcast(): Appearance {
  const a = getAppearance()
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send("appearance-changed", a)
  }
  for (const listener of listeners) listener(a)
  return a
}

/** Saves what's valid in `patch` (theme, transparency) and updates every window. */
export function setAppearance(patch: { theme?: unknown; transparency?: unknown }): Appearance {
  const look = configHelper.setLook(patch || {})
  syncNativeTheme(look.theme)
  return broadcast()
}

/** For the fade shortcuts: + = more see-through. Stays within the allowed range. */
export function adjustTransparency(delta: number): Appearance {
  return setAppearance({ transparency: configHelper.getLook().transparency + delta })
}

export function onAppearanceChange(listener: (a: Appearance) => void): void {
  listeners.push(listener)
}

/** Call once when the app is ready. */
export function initAppearance(): void {
  syncNativeTheme(configHelper.getLook().theme)
  // Dark/light or high contrast switched on the computer: "Match my computer" follows it.
  nativeTheme.on("updated", () => {
    if (configHelper.getLook().theme === "system") broadcast()
  })
}
