// Turning key presses into shortcut strings, and shortcut strings into the little key chips the UI shows.

export interface KeyLike {
  key: string
  code: string
  ctrlKey: boolean
  altKey: boolean
  shiftKey: boolean
  metaKey: boolean
  /** getModifierState("AltGraph"): on keyboards with AltGr, Windows reports Ctrl+Alt as AltGr. */
  altGraph?: boolean
}

const MODIFIER_KEYS = new Set(["Control", "Alt", "AltGraph", "Shift", "Meta", "OS", "Hyper", "Super"])

const NAMED: Record<string, string> = {
  ArrowUp: "Up",
  ArrowDown: "Down",
  ArrowLeft: "Left",
  ArrowRight: "Right",
  Enter: "Enter",
  " ": "Space",
  Backspace: "Backspace",
  Delete: "Delete",
  Insert: "Insert",
  Home: "Home",
  End: "End",
  PageUp: "PageUp",
  PageDown: "PageDown",
  Tab: "Tab",
}

const PUNCT_KEYS = new Set(["-", "=", "[", "]", ";", "'", ",", ".", "/", "\\", "`"])

const PUNCT_BY_CODE: Record<string, string> = {
  Minus: "-",
  Equal: "=",
  BracketLeft: "[",
  BracketRight: "]",
  Semicolon: ";",
  Quote: "'",
  Comma: ",",
  Period: ".",
  Slash: "/",
  Backslash: "\\",
  Backquote: "`",
}

export type Recorded =
  | { kind: "waiting" } // only modifiers so far
  | { kind: "cancel" }
  | { kind: "clear" }
  | { kind: "shortcut"; accelerator: string }
  | { kind: "unsupported" }

/**
 * One keydown while recording. Esc cancels; Backspace or Delete with no modifier clears the shortcut.
 * Letters come from the key the layout says it is (so a German "Z" is Z), falling back to the physical key
 * when AltGr or Option turned it into another character.
 */
export function recordKey(e: KeyLike, isMac: boolean): Recorded {
  if (MODIFIER_KEYS.has(e.key)) return { kind: "waiting" }
  // Ctrl+Alt on a German, Czech or Polish keyboard arrives as AltGr, often without ctrlKey/altKey set:
  // it's the same keys the shortcut will need, so count it as Ctrl+Alt.
  const ctrl = e.ctrlKey || (!!e.altGraph && !isMac)
  const alt = e.altKey || !!e.altGraph
  const anyMod = ctrl || alt || e.metaKey || e.shiftKey
  if (e.key === "Escape" && !anyMod) return { kind: "cancel" }
  if ((e.key === "Backspace" || e.key === "Delete") && !anyMod) return { kind: "clear" }

  let key: string | null = null
  if (NAMED[e.key]) key = NAMED[e.key]
  else if (/^F([1-9]|1[0-9]|2[0-4])$/.test(e.key)) key = e.key
  else if (/^[a-z]$/i.test(e.key)) key = e.key.toUpperCase()
  else if (/^[0-9]$/.test(e.key) && /^(Digit|Numpad)[0-9]$/.test(e.code)) key = e.key
  // Punctuation by what the layout types, so a German "+" key records as Plus, not as the US key in that spot.
  else if (e.key === "+") key = "Plus"
  else if (PUNCT_KEYS.has(e.key)) key = e.key
  else if (/^Key[A-Z]$/.test(e.code)) key = e.code.slice(3)
  else if (/^Digit[0-9]$/.test(e.code)) key = e.code.slice(5)
  else if (PUNCT_BY_CODE[e.code]) key = PUNCT_BY_CODE[e.code]
  if (!key) return { kind: "unsupported" }

  const mods: string[] = []
  if (ctrl) mods.push("Control")
  if (alt) mods.push("Alt")
  if (e.shiftKey) mods.push("Shift")
  if (e.metaKey) mods.push(isMac ? "Command" : "Super")
  return { kind: "shortcut", accelerator: [...mods, key].join("+") }
}

const MAC_SYMBOLS: Record<string, string> = { Control: "⌃", Alt: "⌥", Shift: "⇧", Command: "⌘", Super: "⌘" }
const PC_NAMES: Record<string, string> = { Control: "Ctrl", Alt: "Alt", Shift: "Shift", Command: "Cmd", Super: "Win" }
const KEY_NAMES: Record<string, string> = {
  Up: "↑",
  Down: "↓",
  Left: "←",
  Right: "→",
  Enter: "Enter",
  Backspace: "Backspace",
  PageUp: "PgUp",
  PageDown: "PgDn",
  Delete: "Del",
  Insert: "Ins",
  Plus: "+",
}

/** "Control+Alt+H" → ["Ctrl", "Alt", "H"] (or ["⌃", "⌥", "H"] on a Mac). Empty for "no shortcut". */
export function keyParts(accelerator: string | undefined | null, isMac: boolean): string[] {
  if (!accelerator) return []
  const parts = accelerator.split("+")
  let key = parts.pop() || ""
  // The "=" key is the + key (= and + share it; browsers call Ctrl+= "Ctrl +").
  if (key === "=") key = "Plus"
  const mods = parts.map((m) => (isMac ? MAC_SYMBOLS[m] : PC_NAMES[m]) || m)
  const keyName = isMac && key === "Enter" ? "↵" : isMac && key === "Backspace" ? "⌫" : KEY_NAMES[key] || key
  return [...mods, keyName]
}

export function keyLabel(accelerator: string | undefined | null, isMac: boolean): string {
  const parts = keyParts(accelerator, isMac)
  if (parts.length === 0) return ""
  return isMac ? parts.join("") : parts.join("+")
}
