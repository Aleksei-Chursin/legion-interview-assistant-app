// Plain-words notes about a key combination: what it already does in editors and browsers, which character it
// types on which keyboard (AltGr), and which program probably owns it when Windows won't give it to us.
// Accelerators here are canonical ("Control+Alt+Shift+Key"); on a Mac, Command plays the role of Control.

/** What these do in common editors, coding sites and browsers. */
const USES: Record<string, string> = {
  "Control+Left": "jumps one word left in every editor and text box",
  "Control+Right": "jumps one word right in every editor and text box",
  "Control+Up": "scrolls the code up in VS Code and IntelliJ",
  "Control+Down": "scrolls the code down in VS Code and IntelliJ",
  "Control+Shift+Left": "selects the word on the left in every editor",
  "Control+Shift+Right": "selects the word on the right in every editor",
  "Control+Shift+Up": "moves the line up in IntelliJ",
  "Control+Shift+Down": "moves the line down in IntelliJ",
  "Control+Home": "jumps to the start of the file",
  "Control+End": "jumps to the end of the file",
  "Control+Backspace": "deletes the word before the cursor",
  "Control+Delete": "deletes the word after the cursor",
  "Control+Enter": "runs your code on LeetCode, HackerRank and CoderPad, and inserts a line in VS Code",
  "Control+Shift+Enter": "inserts a line above in VS Code and completes the statement in IntelliJ",
  "Control+'": "runs your code on LeetCode",
  "Control+Space": "opens autocomplete in VS Code and IntelliJ",
  "Control+/": "comments out the line in almost every editor",
  "Control+[": "un-indents the line in VS Code",
  "Control+]": "indents the line in VS Code",
  "Control+=": "zooms in, in Chrome, Edge and VS Code",
  "Control+-": "zooms out, in Chrome, Edge and VS Code",
  "Control+0": "resets the zoom in Chrome, Edge and VS Code",
  "Control+A": "selects everything",
  "Control+B": "toggles the sidebar in VS Code and makes text bold in Google Docs",
  "Control+C": "copies",
  "Control+D": "selects the next match in VS Code and duplicates the line in IntelliJ",
  "Control+F": "opens Find",
  "Control+G": "goes to a line number in VS Code and IntelliJ",
  "Control+H": "opens Find and Replace in VS Code and IntelliJ, and History in Chrome",
  "Control+K": "starts two-key shortcuts in VS Code",
  "Control+L": "selects the line in VS Code and jumps to the address bar in Chrome",
  "Control+N": "opens a new file or window",
  "Control+P": "opens Quick Open in VS Code and Print in Chrome",
  "Control+Q": "quits many apps",
  "Control+R": "reloads the page in Chrome (an unsaved coding pad can lose your code)",
  "Control+S": "saves",
  "Control+T": "opens a new tab",
  "Control+V": "pastes",
  "Control+W": "closes the tab",
  "Control+X": "cuts",
  "Control+Y": "redoes",
  "Control+Z": "undoes",
  "Control+Tab": "switches tabs",
  "Control+Shift+F": "searches in all files in VS Code and IntelliJ",
  "Control+Shift+I": "opens Chrome's developer tools",
  "Control+Shift+K": "deletes the line in VS Code",
  "Control+Shift+L": "selects every match in VS Code",
  "Control+Shift+D": "opens Run and Debug in VS Code",
  "Control+Shift+P": "opens the command palette in VS Code",
  "Control+Shift+T": "reopens the tab you just closed",
  "Control+Shift+N": "opens an incognito window in Chrome",
  "Control+Shift+Z": "redoes",
  "Alt+Up": "moves the line up in VS Code and on LeetCode",
  "Alt+Down": "moves the line down in VS Code and on LeetCode",
  "Alt+Shift+Up": "copies the line up in VS Code",
  "Alt+Shift+Down": "copies the line down in VS Code",
  "Alt+Left": "goes Back in the browser, which can leave the coding page",
  "Alt+Right": "goes Forward in the browser",
  "Alt+Enter": "shows quick fixes in IntelliJ",
  "Alt+Shift+F": "formats the file in VS Code",
  "Control+Alt+Left": "goes back in IntelliJ",
  "Control+Alt+Right": "goes forward in IntelliJ",
  "Control+Alt+L": "reformats the code in IntelliJ",
}

/** What AltGr (= Ctrl+Alt on Windows) types with this key on common keyboards. */
const ALTGR: Record<string, [string, string][]> = {
  Q: [["@", "German"], ["\\", "Czech and Hungarian"], ["@", "Latin American"]],
  W: [["|", "Czech and Hungarian"]],
  E: [["€", "most European"]],
  F: [["[", "Czech and Hungarian"]],
  G: [["]", "Czech and Hungarian"]],
  V: [["@", "Czech and Hungarian"]],
  B: [["{", "Czech and Hungarian"]],
  N: [["}", "Czech and Hungarian"], ["ń", "Polish"]],
  X: [["#", "Czech and Hungarian"], ["ź", "Polish"]],
  C: [["&", "Czech and Hungarian"], ["ć", "Polish"]],
  K: [["ł", "Czech"]],
  L: [["ł", "Polish"], ["Ł", "Czech"]],
  A: [["ą", "Polish"], ["á", "UK and US-International"]],
  S: [["ś", "Polish"], ["ß", "US-International"]],
  Z: [["ż", "Polish"]],
  O: [["ó", "Polish"]],
  U: [["€", "Polish"], ["ú", "UK"]],
  I: [["í", "UK"]],
  M: [["µ", "German"], ["<", "Hungarian"]],
  Y: [[">", "Hungarian"], ["ü", "US-International"]],
  "2": [["@", "Spanish and Swedish"], ["~", "French"], ["²", "German"]],
  "3": [["#", "Spanish and French"], ["£", "Swedish"]],
  "4": [["~", "Spanish"], ["{", "French"], ["$", "Swedish"], ["€", "UK"]],
  "5": [["[", "French"]],
  "6": [["|", "French"]],
  "7": [["{", "German and Swedish"], ["`", "French"]],
  "8": [["[", "German and Swedish"], ["\\", "French"]],
  "9": [["]", "German and Swedish"], ["^", "French"]],
  "0": [["}", "German and Swedish"], ["@", "French"]],
  "1": [["|", "Spanish"], ["~", "Czech"]],
  "=": [["~", "German"], ["}", "French"], ["]", "Spanish and Italian"], ["\\", "Swedish"]],
  "[": [["\\", "German"]],
  "]": [["~", "German"]],
}
const ALTGR_SHIFT: Record<string, string> = { A: "Ą", C: "Ć", E: "Ę", L: "Ł", N: "Ń", O: "Ó", S: "Ś", X: "Ź", Z: "Ż" }

const ARROWS: Record<string, string> = { Up: "↑", Down: "↓", Left: "←", Right: "→" }
const ORDER = ["Control", "Alt", "Shift", "Command", "Super"]

/** "Control+Alt+Up" → "Ctrl+Alt+↑" (Windows) or "⌃⌥↑" (Mac). */
function label(acc: string, mac: boolean): string {
  const parts = acc.split("+")
  const key = parts.pop() || ""
  const mods = [...parts].sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b))
  const k = ARROWS[key] || key
  if (mac) return mods.map((m) => ({ Control: "⌃", Alt: "⌥", Shift: "⇧", Command: "⌘", Super: "⌘" })[m] || m).join("") + k
  return [...mods.map((m) => ({ Control: "Ctrl", Super: "Win" })[m] || m), k].join("+")
}

/** On a Mac the everyday editing shortcuts are on ⌘ where Windows has Ctrl: look them up as if they were Ctrl. */
function asWindows(acc: string, mac: boolean): string {
  if (!mac) return acc
  const parts = acc.split("+")
  const key = parts.pop() || ""
  const mods = parts.map((m) => (m === "Command" ? "Control" : m)).sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b))
  return [...mods, key].join("+")
}

/** "Editors use this to jump one word right..." for a combination people need while coding, else null. */
export function codingNote(acc: string, platform: string): string | null {
  const mac = platform === "darwin"
  // A Mac's Control key isn't its editing key: only ⌘ combinations map onto the Windows Ctrl ones.
  if (mac && acc.split("+").includes("Control")) return null
  const use = USES[asWindows(acc, mac)]
  if (use) return `Taken while coding: ${label(acc, mac)} ${use}. While this app runs, that stops working.`
  const parts = acc.split("+")
  const primary = mac ? "Command" : "Control"
  const mods = parts.slice(0, -1)
  if (mods.length >= 1 && mods.every((m) => m === primary || m === "Shift") && mods.includes(primary)) {
    return `Apps often use ${label(acc, mac)} for their own commands; while this app runs, they won't get it.`
  }
  return null
}

/** "With AltGr this types @ on German keyboards..." for Ctrl+Alt combinations on Windows/Linux, else null. */
export function altGrNote(acc: string, platform: string): string | null {
  if (platform === "darwin") return null
  const parts = acc.split("+")
  const key = parts[parts.length - 1]
  const mods = new Set(parts.slice(0, -1))
  if (!mods.has("Control") || !mods.has("Alt") || mods.has("Command") || mods.has("Super")) return null
  if (mods.has("Shift")) {
    const ch = ALTGR_SHIFT[key]
    return ch ? `On Polish keyboards ${label(acc, false)} types ${ch} (Ctrl+Alt works as AltGr). While this app runs, you couldn't type it.` : null
  }
  const list = ALTGR[key]
  if (!list) return null
  const said = list.map(([ch, where]) => `${ch} on ${where}`).join(", ")
  return `On some keyboards Ctrl+Alt works as AltGr, and ${label(acc, false)} types ${said} keyboards. If you use one of those, you couldn't type it while this app runs.`
}

/** Shortcuts other programs are known to grab, with what they use them for. */
const KNOWN_OWNERS: Record<string, string> = {
  "Control+Alt+Up": "Intel graphics hotkeys (screen rotation)",
  "Control+Alt+Down": "Intel graphics hotkeys (screen rotation)",
  "Control+Alt+Left": "Intel graphics hotkeys (screen rotation)",
  "Control+Alt+Right": "Intel graphics hotkeys (screen rotation)",
  "Control+Alt+F12": "Intel graphics settings",
  "Control+Alt+A": "KeePass auto-type",
  "Control+Alt+T": "the terminal shortcut on Linux",
  "Alt+Z": "the NVIDIA overlay",
  "Alt+F1": "NVIDIA (screenshot)",
  "Alt+F9": "NVIDIA (recording)",
  "Alt+F10": "NVIDIA (instant replay)",
  "Alt+R": "the NVIDIA or AMD performance overlay",
  "Control+Shift+O": "the AMD Radeon overlay",
  "Control+Shift+E": "AMD Radeon (recording)",
  "Control+Shift+S": "AMD Radeon (save replay)",
  "Alt+Space": "PowerToys Run",
  "Control+Shift+Space": "1Password Quick Access",
  "Control+Shift+M": "Teams or Discord (mute)",
  "Alt+A": "Zoom (mute)",
}

/** Programs that commonly register global shortcuts, by process name. */
const HOTKEY_PROGRAMS: [RegExp, string][] = [
  [/^igfx(hk|em|tray)/i, "Intel graphics hotkeys"],
  [/^(radeonsoftware|amdrsserv|amdow)/i, "AMD Radeon Software"],
  [/^(nvidia share|nvidia overlay|nvidia app)/i, "NVIDIA overlay"],
  [/^powertoys/i, "PowerToys"],
  [/^autohotkey/i, "AutoHotkey"],
  [/^sharex/i, "ShareX"],
  [/^lightshot/i, "Lightshot"],
  [/^greenshot/i, "Greenshot"],
  [/^snagit/i, "Snagit"],
  [/^flameshot/i, "Flameshot"],
  [/^obs(64|32)?\b/i, "OBS Studio"],
  [/^discord/i, "Discord"],
  [/^(ms-teams|teams)\b/i, "Microsoft Teams"],
  [/^zoom\b/i, "Zoom"],
  [/^keepass/i, "KeePass"],
  [/^1password/i, "1Password"],
  [/^ditto/i, "Ditto"],
  [/^(flux|f\.lux)/i, "f.lux"],
  [/^logi/i, "Logitech software"],
  [/^everything\b/i, "Everything"],
]

/** Which of the running processes are programs known to register global shortcuts. */
export function hotkeyProgramsRunning(processNames: string[]): string[] {
  const found = new Set<string>()
  for (const name of processNames) {
    for (const [re, program] of HOTKEY_PROGRAMS) if (re.test(name.trim())) found.add(program)
  }
  return [...found]
}

/** Why a shortcut couldn't be registered, as specifically as we can tell. */
export function takenNote(acc: string, platform: string, running: string[]): string {
  const mac = platform === "darwin"
  const name = label(acc, mac)
  const owner = KNOWN_OWNERS[acc]
  const programs = hotkeyProgramsRunning(running)
  if (owner) {
    const ownerRunning = programs.find((p) => owner.toLowerCase().includes(p.toLowerCase().split(" ")[0]))
    return `${name} is taken, usually by ${owner}${ownerRunning ? ` (${ownerRunning} is running now)` : ""}. Turn it off there or pick another key here.`
  }
  const system = mac ? "macOS" : platform === "win32" ? "Windows" : "Your system"
  if (programs.length > 0) {
    return `${name} is taken by another program. ${system} doesn't say which; running now and known for global shortcuts: ${programs.join(", ")}. Check their settings or pick another key here.`
  }
  return `${name} is taken by another program. ${system} doesn't say which (usually a screenshot tool, a game or video overlay, or an AutoHotkey script). Pick another key here.`
}
