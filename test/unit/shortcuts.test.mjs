// Keyboard shortcuts: defaults that leave coding keys alone, a member's own choices, and the key recorder.
import { assert, load, run, test } from "../helpers.mjs"

const { SHORTCUT_ACTIONS, parseAccelerator, checkShortcut, resolveShortcuts, overridesFrom, setShortcut, repairAltGrOverrides } = load("electron/shortcutConfig")
const { recordKey, keyParts, keyLabel } = load("src/lib/shortcutKeys")
const { takenNote, hotkeyProgramsRunning } = load("electron/shortcutNotes")

// Keys people press all the time while coding: they must never be taken by a default.
const CODING = [
  "Control+Left", "Control+Right", "Control+Up", "Control+Down", "Control+Shift+Left", "Control+Shift+Right",
  "Control+Enter", "Control+Shift+Enter", "Control+H", "Control+B", "Control+L", "Control+R", "Control+Q",
  "Control+[", "Control+]", "Control+-", "Control+=", "Control+0", "Control+Backspace", "Control+Space",
  "Alt+Up", "Alt+Down", "Alt+Shift+Up", "Alt+Shift+Down", "Control+Shift+K", "Control+Shift+L", "Control+Shift+D",
]

test("defaults: unique, valid, nothing used while coding, no AltGr characters", () => {
  const defaults = SHORTCUT_ACTIONS.map((a) => a.default).filter(Boolean)
  assert.equal(new Set(defaults).size, defaults.length, "no two actions share a key")
  for (const a of SHORTCUT_ACTIONS) {
    if (!a.default) continue
    for (const platform of ["win32", "darwin", "linux"]) {
      const c = checkShortcut(a.default, platform)
      assert.equal(c.error, undefined, `${a.id}: ${c.error}`)
      if (!a.id.startsWith("zoom")) assert.equal(c.warning, undefined, `${a.id} on ${platform}: ${c.warning}`)
      assert.equal(c.value, a.default, "defaults are written the canonical way")
    }
    if (!a.id.startsWith("zoom")) assert.ok(!CODING.includes(a.default), `${a.id} takes a coding key`)
  }
  const byId = Object.fromEntries(SHORTCUT_ACTIONS.map((a) => [a.id, a.default]))
  assert.equal(byId.scrollDown, "Control+Alt+Down")
  // Text size: the same keys as browser zoom, as asked; Settings says what that costs.
  assert.equal(byId.zoomIn, "Control+=")
  assert.equal(byId.zoomOut, "Control+-")
  assert.match(checkShortcut(byId.zoomIn, "win32").warning, /zooms in, in Chrome/)
  for (const a of SHORTCUT_ACTIONS) assert.ok(a.description.length > 20, `${a.id} is explained`)
  assert.notEqual(byId.scrollDown, byId.moveDown, "scrolling never moves the window")
})

test("parse: aliases, any order, named keys; junk is refused", () => {
  assert.deepEqual(parseAccelerator("ctrl+alt+h"), { modifiers: ["Control", "Alt"], key: "H" })
  assert.deepEqual(parseAccelerator("Shift+Option+Ctrl+pageup"), { modifiers: ["Control", "Alt", "Shift"], key: "PageUp" })
  assert.deepEqual(parseAccelerator("Cmd+Return"), { modifiers: ["Command"], key: "Enter" })
  assert.deepEqual(parseAccelerator("F9"), { modifiers: [], key: "F9" })
  for (const bad of ["", "Control+", "Control+Control+H", "Hyper+H", "Control+Esc", "Control+F25", "Control+AB", 42, null, "x".repeat(80)]) {
    assert.equal(parseAccelerator(bad), null, String(bad))
  }
})

test("check: needs Ctrl/Alt, refuses system keys, warns about coding keys and AltGr", () => {
  assert.match(checkShortcut("K", "win32").error, /Ctrl or Alt/)
  assert.match(checkShortcut("Shift+K", "win32").error, /Ctrl or Alt/)
  assert.equal(checkShortcut("F8", "win32").error, undefined, "a function key alone is fine")
  assert.match(checkShortcut("Alt+Tab", "win32").error, /switches windows/)
  assert.match(checkShortcut("Control+Alt+Delete", "win32").error, /security screen/)
  assert.match(checkShortcut("K", "win32").error, /the K key would stop typing/)
  // Specific: what the key does and where.
  assert.equal(checkShortcut("Control+Right", "win32").warning, "Taken while coding: Ctrl+→ jumps one word right in every editor and text box. While this app runs, that stops working.")
  assert.match(checkShortcut("Control+Enter", "win32").warning, /runs your code on LeetCode, HackerRank and CoderPad/)
  assert.match(checkShortcut("Command+Shift+L", "darwin").warning, /selects every match in VS Code/)
  assert.match(checkShortcut("Alt+Up", "win32").warning, /moves the line up in VS Code/)
  assert.match(checkShortcut("Control+Shift+S", "win32").warning, /Apps often use Ctrl\+Shift\+S/, "unknown ones still get a note")
  // AltGr = Ctrl+Alt: German Q is @, Polish L is ł, Czech B is {.
  assert.match(checkShortcut("Control+Alt+Q", "win32").warning, /types @ on German, \\ on Czech and Hungarian/)
  assert.match(checkShortcut("Control+Alt+L", "win32").warning, /ł on Polish/)
  assert.match(checkShortcut("Control+Alt+B", "win32").warning, /\{ on Czech and Hungarian/)
  assert.match(checkShortcut("Control+Alt+7", "win32").warning, /\{ on German and Swedish/)
  assert.match(checkShortcut("Control+Alt+[", "win32").warning, /types \\ on German/)
  assert.match(checkShortcut("Control+Alt+Shift+L", "win32").warning, /Polish keyboards .* types Ł/)
  assert.match(checkShortcut("Control+Alt+=", "win32").warning, /~ on German, \} on French/)
  assert.match(checkShortcut("Control+Alt+0", "win32").warning, /\} on German and Swedish/)
  assert.equal(checkShortcut("Control+Alt+-", "win32").warning, undefined)
  assert.equal(checkShortcut("Control+Alt+Shift+Q", "win32").warning, undefined)
  assert.equal(checkShortcut("Control+Alt+Q", "darwin").warning, undefined, "Control+Option types nothing on a Mac")
  assert.deepEqual(checkShortcut("", "win32"), { value: "" }, "empty = off")
})

test("resolve: saved choices over defaults; bad or duplicate entries fall back", () => {
  const r = resolveShortcuts({ screenshot: "ctrl+alt+y", reset: "K", liveDeep: "", nope: "Control+Alt+F1" }, "win32")
  assert.equal(r.screenshot, "Control+Alt+Y")
  assert.equal(r.reset, "Control+Alt+R", "an invalid saved key falls back to the default")
  assert.equal(r.liveDeep, "", "turned off stays off")
  assert.equal(r.toggleWindow, "Control+Alt+H")
  const dup = resolveShortcuts({ quit: "Control+Alt+H" }, "win32")
  assert.equal(dup.toggleWindow, "Control+Alt+H")
  assert.equal(dup.quit, "", "the later action loses a duplicated key")
  assert.deepEqual(resolveShortcuts(null, "win32"), resolveShortcuts({}, "win32"))
  assert.deepEqual(overridesFrom(resolveShortcuts({}, "win32")), {}, "only changes are saved")
})

test("repair: keys saved without their Alt (AltGr keyboards) go back to the default; real choices stay", () => {
  const r = repairAltGrOverrides({ screenshot: "Control+P", reset: "Control+R", toggleWindow: "Control+Alt+F7", liveDeep: "" })
  assert.deepEqual(r.repaired, { toggleWindow: "Control+Alt+F7", liveDeep: "" })
  assert.deepEqual(r.dropped, ["screenshot", "reset"])
  assert.deepEqual(repairAltGrOverrides(undefined), { repaired: {}, dropped: [] })
})

test("set: saves one change, refuses a key another action has, names it", () => {
  const ok = setShortcut({}, "screenshot", "Control+Alt+F2", "win32")
  assert.equal(ok.ok, true)
  assert.deepEqual(overridesFrom(ok.resolved), { screenshot: "Control+Alt+F2" })
  const taken = setShortcut({}, "screenshot", "Control+Alt+H", "win32")
  assert.equal(taken.ok, false)
  assert.match(taken.error, /Show or hide the window/)
  const same = setShortcut({}, "screenshot", "Control+Alt+P", "win32")
  assert.equal(same.ok, true, "setting its own key again is fine")
  assert.deepEqual(overridesFrom(same.resolved), {})
  assert.equal(setShortcut({}, "bogus", "Control+Alt+F2", "win32").ok, false)
  const warn = setShortcut({}, "screenshot", "Control+Shift+F", "win32")
  assert.equal(warn.ok, true)
  assert.match(warn.warning, /searches in all files/)
})

const ev = (o) => ({ key: "", code: "", ctrlKey: false, altKey: false, shiftKey: false, metaKey: false, ...o })

test("recorder: modifiers wait, Esc cancels, Backspace clears, AltGr/Option characters map back to the key", () => {
  assert.deepEqual(recordKey(ev({ key: "Control", ctrlKey: true }), false), { kind: "waiting" })
  assert.deepEqual(recordKey(ev({ key: "Escape" }), false), { kind: "cancel" })
  assert.deepEqual(recordKey(ev({ key: "Backspace" }), false), { kind: "clear" })
  assert.deepEqual(recordKey(ev({ key: "Backspace", ctrlKey: true, altKey: true }), false), { kind: "shortcut", accelerator: "Control+Alt+Backspace" })
  assert.deepEqual(recordKey(ev({ key: "h", code: "KeyH", ctrlKey: true, altKey: true }), false), { kind: "shortcut", accelerator: "Control+Alt+H" })
  // German keyboard: AltGr+Q types "@", the shortcut is still Q.
  assert.deepEqual(recordKey(ev({ key: "@", code: "KeyQ", ctrlKey: true, altKey: true }), false), { kind: "shortcut", accelerator: "Control+Alt+Q" })
  // Czech/German/Polish keyboards: Ctrl+Alt arrives as AltGr, sometimes with ctrlKey only or nothing set.
  // It must still record Ctrl+Alt+P, not Ctrl+P (that was saved by mistake before).
  assert.deepEqual(recordKey(ev({ key: "p", code: "KeyP", ctrlKey: true, altGraph: true }), false), { kind: "shortcut", accelerator: "Control+Alt+P" })
  assert.deepEqual(recordKey(ev({ key: "p", code: "KeyP", altGraph: true }), false), { kind: "shortcut", accelerator: "Control+Alt+P" })
  assert.deepEqual(recordKey(ev({ key: "AltGraph", ctrlKey: true, altGraph: true }), false), { kind: "waiting" })
  // German keyboard: the key labelled Z sends code KeyY; the layout's letter wins.
  assert.deepEqual(recordKey(ev({ key: "z", code: "KeyY", ctrlKey: true, altKey: true }), false), { kind: "shortcut", accelerator: "Control+Alt+Z" })
  // Mac: Option+P types "π".
  assert.deepEqual(recordKey(ev({ key: "π", code: "KeyP", ctrlKey: true, altKey: true }), true), { kind: "shortcut", accelerator: "Control+Alt+P" })
  assert.deepEqual(recordKey(ev({ key: "ArrowDown", ctrlKey: true, altKey: true, shiftKey: true }), false), { kind: "shortcut", accelerator: "Control+Alt+Shift+Down" })
  assert.deepEqual(recordKey(ev({ key: "Enter", metaKey: true }), true), { kind: "shortcut", accelerator: "Command+Enter" })
  assert.deepEqual(recordKey(ev({ key: "{", code: "Digit7", ctrlKey: true, altKey: true }), false), { kind: "shortcut", accelerator: "Control+Alt+7" })
  assert.deepEqual(recordKey(ev({ key: "Dead", code: "IntlBackslash", ctrlKey: true }), false), { kind: "unsupported" })
  // Whatever the recorder makes, the main process accepts.
  for (const e of [ev({ key: "h", code: "KeyH", ctrlKey: true, altKey: true }), ev({ key: "F5" , altKey: true}), ev({ key: "-", code: "Minus", ctrlKey: true, altKey: true })]) {
    const r = recordKey(e, false)
    assert.ok(parseAccelerator(r.accelerator), r.accelerator)
  }
})

test("taken keys: the likely owner, or the programs running that grab shortcuts", () => {
  assert.equal(
    takenNote("Control+Alt+Up", "win32", ["igfxHK.exe", "chrome.exe"]),
    "Ctrl+Alt+↑ is taken, usually by Intel graphics hotkeys (screen rotation) (Intel graphics hotkeys is running now). Turn it off there or pick another key here."
  )
  assert.match(takenNote("Control+Alt+Up", "win32", []), /usually by Intel graphics hotkeys \(screen rotation\)\. Turn it off/)
  assert.match(takenNote("Control+Alt+F9", "win32", ["ShareX.exe", "AutoHotkey64.exe", "Code.exe"]), /running now and known for global shortcuts: ShareX, AutoHotkey\./)
  assert.match(takenNote("Control+Alt+F9", "win32", ["Code.exe"]), /Windows doesn't say which \(usually a screenshot tool/)
  assert.deepEqual(hotkeyProgramsRunning(["RadeonSoftware.exe", "NVIDIA Share.exe", "PowerToys.exe", "obs64.exe"]), ["AMD Radeon Software", "NVIDIA overlay", "PowerToys", "OBS Studio"])
})

test("key chips: Windows names and Mac symbols", () => {
  assert.deepEqual(keyParts("Control+Alt+H", false), ["Ctrl", "Alt", "H"])
  assert.deepEqual(keyParts("Control+Alt+Shift+Down", false), ["Ctrl", "Alt", "Shift", "↓"])
  assert.deepEqual(keyParts("Control+Alt+Enter", true), ["⌃", "⌥", "↵"])
  assert.equal(keyLabel("Control+Alt+PageUp", false), "Ctrl+Alt+PgUp")
  assert.equal(keyLabel("Control+=", false), "Ctrl++", "the = key is the + key")
  assert.equal(keyLabel("Control+-", false), "Ctrl+-")
  assert.equal(keyLabel("Control+Shift+=", true), "⌃⇧+")
  assert.equal(keyLabel("Control+Alt+Backspace", true), "⌃⌥⌫")
  assert.deepEqual(keyParts("", false), [])
  assert.equal(keyLabel(undefined, false), "")
})

await run("keyboard shortcuts")
