// Keyboard shortcuts: the actions, their defaults, and the rules for a member's own choices.
import { altGrNote, codingNote } from "./shortcutNotes"
//
// Defaults avoid keys people use while coding: Ctrl+arrows (jump by word), Ctrl+Enter (run code on most
// interview sites), Ctrl+H (replace), Ctrl+[ ] (indent), Ctrl+L, Ctrl+B, Ctrl+R, Ctrl+-/= (browser zoom).
// They all use Ctrl+Alt (Control+Option on a Mac). On many European keyboards Ctrl+Alt is AltGr, and
// AltGr+letter types a character (@ on a German Q, ł on a Polish L, { on a Czech B), so the defaults only use
// letters that type nothing important with AltGr (H, J, P, R, T, D) and keys that type nothing at all.

export type ShortcutId =
  | "toggleWindow"
  | "screenshot"
  | "solve"
  | "deleteLast"
  | "reset"
  | "scrollUp"
  | "scrollDown"
  | "moveLeft"
  | "moveRight"
  | "moveUp"
  | "moveDown"
  | "liveToggle"
  | "liveAnswer"
  | "liveDeep"
  | "liveChat"
  | "opacityDown"
  | "opacityUp"
  | "zoomIn"
  | "zoomOut"
  | "zoomReset"
  | "quit"

export interface ShortcutAction {
  id: ShortcutId
  label: string
  group: "Screenshots" | "Window" | "Live mode" | "Display" | "App"
  default: string
  /** What it does, shown in Settings. */
  description: string
}

export const SHORTCUT_ACTIONS: ShortcutAction[] = [
  {
    id: "screenshot",
    label: "Take a screenshot",
    group: "Screenshots",
    default: "Control+Alt+P",
    description: "Captures the screen the overlay is on (the overlay itself never shows in it). Take up to five if the problem doesn't fit on one screen.",
  },
  {
    id: "solve",
    label: "Solve",
    group: "Screenshots",
    default: "Control+Alt+Enter",
    description:
      "Sends the screenshots and shows the problem, the approach, the code and its complexity. With no screenshot yet, it takes one first. After a solution, it reviews your own code from new screenshots.",
  },
  {
    id: "deleteLast",
    label: "Delete the last screenshot",
    group: "Screenshots",
    default: "Control+Alt+Backspace",
    description: "Removes the most recent screenshot, e.g. if it caught the wrong window.",
  },
  {
    id: "reset",
    label: "Start over",
    group: "Screenshots",
    default: "Control+Alt+R",
    description:
      "Clears the screen: stops what's running and removes the screenshots, the solution and the live answer. Live mode keeps listening and keeps the transcript.",
  },
  {
    id: "toggleWindow",
    label: "Show or hide the window",
    group: "Window",
    default: "Control+Alt+H",
    description: "Hides the overlay completely (it's never in screen shares anyway). Press again to bring it back.",
  },
  {
    id: "scrollUp",
    label: "Scroll the answer up",
    group: "Window",
    default: "Control+Alt+Up",
    description: "Scrolls a long answer without clicking into the window.",
  },
  {
    id: "scrollDown",
    label: "Scroll the answer down",
    group: "Window",
    default: "Control+Alt+Down",
    description: "Scrolls a long answer without clicking into the window.",
  },
  { id: "moveLeft", label: "Move the window left", group: "Window", default: "Control+Alt+Shift+Left", description: "Moves the overlay so it doesn't cover what you need to see." },
  { id: "moveRight", label: "Move the window right", group: "Window", default: "Control+Alt+Shift+Right", description: "Moves the overlay so it doesn't cover what you need to see." },
  { id: "moveUp", label: "Move the window up", group: "Window", default: "Control+Alt+Shift+Up", description: "Moves the overlay so it doesn't cover what you need to see." },
  { id: "moveDown", label: "Move the window down", group: "Window", default: "Control+Alt+Shift+Down", description: "Moves the overlay so it doesn't cover what you need to see." },
  {
    id: "liveToggle",
    label: "Start or stop listening",
    group: "Live mode",
    default: "Control+Alt+T",
    description: "Live mode listens to the call, shows a transcript and suggests what to say.",
  },
  {
    id: "liveAnswer",
    label: "Answer that",
    group: "Live mode",
    default: "Control+Alt+J",
    description:
      "While listening: suggests what to say to what was just asked (it uses your screen too). Not listening, or nothing said yet: it answers what's on your screen instead.",
  },
  {
    id: "liveDeep",
    label: "Smart answer",
    group: "Live mode",
    default: "Control+Alt+D",
    description: "A stronger model thinks longer and can search the web. Slower; for hard questions.",
  },
  {
    id: "liveChat",
    label: "Type a question",
    group: "Live mode",
    default: "Control+Alt+Shift+T",
    description: "Puts the cursor in the \"Ask anything\" box so you can type a question or a /command.",
  },
  { id: "zoomIn", label: "Bigger text", group: "Display", default: "Control+=", description: "Makes everything in the overlay bigger. Same keys as zooming in a browser." },
  { id: "zoomOut", label: "Smaller text", group: "Display", default: "Control+-", description: "Makes everything in the overlay smaller. Same keys as zooming out in a browser." },
  { id: "zoomReset", label: "Normal text size", group: "Display", default: "Control+0", description: "Back to the normal text size." },
  { id: "opacityDown", label: "More see-through", group: "Display", default: "Control+Alt+PageDown", description: "Lets more of the screen behind show through the panels. Text stays solid. Also in Settings → Look." },
  { id: "opacityUp", label: "More solid", group: "Display", default: "Control+Alt+PageUp", description: "Makes the panels more solid, down to fully solid." },
  { id: "quit", label: "Quit the app", group: "App", default: "Control+Alt+Shift+Q", description: "Closes the app completely." },
]

export const SHORTCUT_IDS = SHORTCUT_ACTIONS.map((a) => a.id)

const MODIFIER_ALIASES: Record<string, "Control" | "Alt" | "Shift" | "Command" | "Super"> = {
  control: "Control",
  ctrl: "Control",
  alt: "Alt",
  option: "Alt",
  altgr: "Alt",
  shift: "Shift",
  command: "Command",
  cmd: "Command",
  super: "Super",
  meta: "Super",
  win: "Super",
}
const MODIFIER_ORDER = ["Control", "Alt", "Shift", "Command", "Super"] as const

const NAMED_KEYS: Record<string, string> = {
  up: "Up",
  down: "Down",
  left: "Left",
  right: "Right",
  enter: "Enter",
  return: "Enter",
  space: "Space",
  backspace: "Backspace",
  delete: "Delete",
  insert: "Insert",
  home: "Home",
  end: "End",
  pageup: "PageUp",
  pagedown: "PageDown",
  tab: "Tab",
  plus: "Plus",
}
const PUNCTUATION = new Set(["-", "=", "[", "]", ";", "'", ",", ".", "/", "\\", "`"])

export interface ParsedShortcut {
  modifiers: string[]
  key: string
}

/** "ctrl+alt+h" → { modifiers: ["Control","Alt"], key: "H" }; null when it isn't a usable shortcut. */
export function parseAccelerator(input: unknown): ParsedShortcut | null {
  if (typeof input !== "string") return null
  const raw = input.trim()
  if (!raw || raw.length > 60) return null
  // "+" itself can't be a key in the string form; Electron calls it "Plus".
  const parts = raw.split("+").map((p) => p.trim())
  if (parts.some((p) => !p)) return null
  const keyPart = parts.pop()!
  const mods = new Set<string>()
  for (const p of parts) {
    const m = MODIFIER_ALIASES[p.toLowerCase()]
    if (!m || mods.has(m)) return null
    mods.add(m)
  }
  let key: string | null = null
  const lower = keyPart.toLowerCase()
  if (/^[a-z0-9]$/i.test(keyPart)) key = keyPart.toUpperCase()
  else if (/^f([1-9]|1[0-9]|2[0-4])$/i.test(keyPart)) key = keyPart.toUpperCase()
  else if (NAMED_KEYS[lower]) key = NAMED_KEYS[lower]
  else if (PUNCTUATION.has(keyPart)) key = keyPart
  if (!key) return null
  return { modifiers: MODIFIER_ORDER.filter((m) => mods.has(m)), key }
}

export function formatAccelerator(p: ParsedShortcut): string {
  return [...p.modifiers, p.key].join("+")
}

export interface ShortcutCheck {
  /** Canonical form to save, or "" for "no shortcut". */
  value?: string
  error?: string
  warning?: string
}

const RESERVED: Record<string, string> = {
  "Control+Alt+Delete": "Windows uses Ctrl+Alt+Delete for its security screen.",
  "Alt+Tab": "Alt+Tab switches windows.",
  "Alt+Shift+Tab": "Alt+Shift+Tab switches windows.",
  "Control+Alt+Tab": "Ctrl+Alt+Tab is the Windows window switcher.",
  "Alt+F4": "Alt+F4 closes the window in front.",
  "Control+Shift+Escape": "Ctrl+Shift+Esc opens Task Manager.",
  "Command+Tab": "⌘Tab switches apps.",
  "Command+Space": "⌘Space opens Spotlight.",
  "Command+Q": "⌘Q quits the app in front.",
}

/**
 * Checks one shortcut a member picked. Errors block saving; warnings are shown but allowed.
 * `platform` is process.platform: on a Mac, Control+Option never types a character.
 */
export function checkShortcut(input: string, platform: string): ShortcutCheck {
  if (input === "") return { value: "" }
  const p = parseAccelerator(input)
  if (!p) return { error: "That key can't be used as a shortcut." }
  const value = formatAccelerator(p)
  const mods = new Set(p.modifiers)
  const isFn = /^F\d+$/.test(p.key)
  const strong = mods.has("Control") || mods.has("Alt") || mods.has("Command") || mods.has("Super")
  if (!strong && !isFn) {
    return { error: `Add Ctrl or Alt: on its own, ${p.modifiers.length ? "this" : `the ${p.key} key`} would stop typing for every other app.` }
  }
  if (RESERVED[value]) return { error: RESERVED[value] }
  if (p.key === "Tab" && mods.has("Alt")) return { error: "Alt+Tab combinations switch windows." }

  const warning = [codingNote(value, platform), altGrNote(value, platform)].filter(Boolean).join(" ")
  return warning ? { value, warning } : { value }
}

/** Member's saved choices merged over the defaults. Bad saved entries fall back to the default. */
export function resolveShortcuts(saved: unknown, platform: string): Record<ShortcutId, string> {
  const out = {} as Record<ShortcutId, string>
  const s = saved && typeof saved === "object" ? (saved as Record<string, unknown>) : {}
  for (const a of SHORTCUT_ACTIONS) {
    const v = s[a.id]
    if (typeof v === "string") {
      const check = checkShortcut(v, platform)
      if (check.value !== undefined && !check.error) {
        out[a.id] = check.value
        continue
      }
    }
    out[a.id] = a.default
  }
  // Two actions can't share a key: the later one loses it.
  const seen = new Set<string>()
  for (const a of SHORTCUT_ACTIONS) {
    const v = out[a.id]
    if (!v) continue
    if (seen.has(v)) out[a.id] = ""
    else seen.add(v)
  }
  return out
}

/** Only what differs from the defaults is saved, so new defaults reach people who never changed a key. */
export function overridesFrom(resolved: Record<ShortcutId, string>): Partial<Record<ShortcutId, string>> {
  const out: Partial<Record<ShortcutId, string>> = {}
  for (const a of SHORTCUT_ACTIONS) if (resolved[a.id] !== a.default) out[a.id] = resolved[a.id]
  return out
}

export interface SetResult {
  ok: boolean
  error?: string
  warning?: string
  resolved: Record<ShortcutId, string>
}

/** Applies one change. A key already used by another action is refused (and named). */
export function setShortcut(saved: unknown, id: string, input: string, platform: string): SetResult {
  const resolved = resolveShortcuts(saved, platform)
  const action = SHORTCUT_ACTIONS.find((a) => a.id === id)
  if (!action) return { ok: false, error: "Unknown action.", resolved }
  const check = checkShortcut(input, platform)
  if (check.error || check.value === undefined) return { ok: false, error: check.error, resolved }
  if (check.value) {
    const other = SHORTCUT_ACTIONS.find((a) => a.id !== id && resolved[a.id] === check.value)
    if (other) return { ok: false, error: `Already used for "${other.label}".`, resolved }
  }
  resolved[action.id] = check.value
  return { ok: true, warning: check.warning, resolved }
}

/**
 * Earlier versions recorded Ctrl+Alt+<key> as Ctrl+<key> on AltGr keyboards. A saved key that is exactly a
 * default without its Alt is that mistake: drop it, so the default comes back.
 */
export function repairAltGrOverrides(saved: unknown): { repaired: Record<string, string>; dropped: string[] } {
  const s = saved && typeof saved === "object" ? { ...(saved as Record<string, string>) } : {}
  const dropped: string[] = []
  for (const a of SHORTCUT_ACTIONS) {
    const v = s[a.id]
    if (typeof v === "string" && a.default.includes("Control+Alt+") && v === a.default.replace("Control+Alt+", "Control+")) {
      delete s[a.id]
      dropped.push(a.id)
    }
  }
  return { repaired: s, dropped }
}
