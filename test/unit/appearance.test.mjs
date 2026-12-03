// Settings → Look: colour schemes and panel transparency follow WCAG contrast rules, and old settings move over.
import { fileURLToPath } from "node:url"
import fs from "node:fs"
import path from "node:path"
import { assert, load, run, test, userData } from "../helpers.mjs"

const A = load("electron/appearance")
const THEMES = ["dark", "light", "contrast"]

test("transparency: 0 to 35% on 5% steps; anything else is refused", () => {
  assert.equal(A.DEFAULT_TRANSPARENCY, 0.05, "almost solid by default")
  assert.equal(A.cleanTransparency(0.07), 0.05)
  assert.equal(A.cleanTransparency(0.9), A.MAX_TRANSPARENCY)
  assert.equal(A.cleanTransparency(-1), 0)
  assert.equal(A.cleanTransparency(0.3), 0.3)
  for (const bad of [NaN, Infinity, "0.2", null, undefined]) assert.equal(A.cleanTransparency(bad), null)
  assert.equal(A.cleanThemeChoice("light"), "light")
  assert.equal(A.cleanThemeChoice("pink"), null)
})

test("'Match my computer' follows dark/light and the system's high-contrast mode", () => {
  assert.equal(A.resolveTheme("system", { dark: true }), "dark")
  assert.equal(A.resolveTheme("system", { dark: false }), "light")
  assert.equal(A.resolveTheme("system", { dark: false, highContrast: true }), "contrast")
  assert.equal(A.resolveTheme("light", { dark: true, highContrast: true }), "light", "an explicit choice wins")
})

test("readability: main text is 4.5:1 or better over any screen at every allowed transparency", () => {
  for (const theme of THEMES) {
    for (let t = 0; t <= A.MAX_TRANSPARENCY + 1e-9; t += A.TRANSPARENCY_STEP) {
      const c = A.worstContrast(theme, t, A.THEMES[theme].fg, 0.9)
      assert.ok(c >= 4.5, `${theme} at ${Math.round(t * 100)}%: ${c.toFixed(2)}:1`)
    }
    // One more step would break it for at least one scheme: the cap isn't stricter than needed.
  }
  assert.ok(THEMES.some((th) => A.worstContrast(th, A.MAX_TRANSPARENCY + A.TRANSPARENCY_STEP, A.THEMES[th].fg, 0.9) < 4.5))
})

test("readability: faint hint text passes 4.5:1 at the default, and the Settings note says when it stops", () => {
  for (const theme of THEMES) {
    assert.ok(A.hintsReadable(theme, A.DEFAULT_TRANSPARENCY), `${theme} hints at the default`)
    assert.ok(!A.hintsReadable(theme, A.MAX_TRANSPARENCY) || theme === "contrast", `${theme}: the note shows at the max`)
  }
})

test("accent colours (used as text) keep 4.5:1 in every scheme", () => {
  for (const theme of THEMES) {
    for (const family of ["red", "amber", "yellow", "green", "emerald", "sky", "blue"]) {
      for (const shade of [200, 300]) {
        const c = A.worstContrast(theme, A.DEFAULT_TRANSPARENCY, A.shadeColor(theme, family, shade))
        assert.ok(c >= 4.5, `${theme} ${family}-${shade}: ${c.toFixed(2)}:1`)
      }
    }
    for (const cls of [["red", 400], ["blue", 400]]) {
      const c = A.worstContrast(theme, A.DEFAULT_TRANSPARENCY, A.shadeColor(theme, ...cls))
      assert.ok(c >= 4.5, `${theme} ${cls.join("-")}: ${c.toFixed(2)}:1`)
    }
  }
  // Light scheme: pastels made for dark backgrounds turn into their darker mirror.
  assert.deepEqual(A.shadeColor("light", "sky", 300), A.shadeColor("dark", "sky", 800))
})

test("dark scheme follows Material: dark grey, not black, and off-white text", () => {
  const { surface, fg } = A.THEMES.dark
  assert.ok(surface.some((c) => c > 0) && Math.max(...surface) < 40, "dark grey panel")
  assert.ok(Math.min(...fg) < 255, "not pure white text")
  assert.equal(A.windowBackground("light"), "#fafafa")
})

test("style sheet: every scheme's variables, and faint text raised only by exact class", () => {
  const css = A.appearanceCss()
  for (const theme of THEMES) assert.ok(css.includes(theme === "dark" ? ':root,[data-theme="dark"]{color-scheme:dark;' : `[data-theme="${theme}"]{color-scheme:`), theme)
  assert.ok(css.includes("--c-sky-300:"))
  assert.ok(css.includes(':where([data-theme="light"]) [class~="text-white/40"]{color:rgb(var(--fg) / 0.62)}'))
  assert.ok(!css.includes('[class~="text-white/60"]{color:rgb(var(--fg) / 0.55)}'), "text that's already readable is left alone")
  assert.ok(css.includes('[data-theme="contrast"]) [class~="border-white/10"]'), "high contrast: borders stand out")
})

test("tailwind.config.js themes the same colour families as appearance.ts", () => {
  const cfg = fs.readFileSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../tailwind.config.js"), "utf8")
  const list = (name) => JSON.parse(cfg.match(new RegExp(`const ${name} = (\\[[^\\]]*\\])`))[1])
  assert.deepEqual(list("FAMILIES"), [...A.FAMILIES])
  assert.deepEqual(list("SHADES"), [...A.SHADES])
})

test("saved settings: the old whole-window fade goes back to solid; panels start almost solid", () => {
  fs.writeFileSync(path.join(userData, "config.json"), JSON.stringify({ configVersion: 3, opacity: 0.4, shortcuts: {}, language: "java" }))
  const { ConfigHelper } = load("electron/ConfigHelper")
  const helper = new ConfigHelper()
  const config = helper.loadConfig()
  assert.equal(config.opacity, 1)
  assert.equal(config.configVersion, 4)
  assert.equal(config.language, "java", "other settings kept")
  assert.deepEqual(helper.getLook(), { theme: "system", transparency: 0.05 })
  assert.deepEqual(helper.setLook({ theme: "light", transparency: 0.27 }), { theme: "light", transparency: 0.25 })
  assert.deepEqual(helper.setLook({ theme: "neon", transparency: "a lot" }), { theme: "light", transparency: 0.25 }, "bad values ignored")
  // A hand-edited file with nonsense falls back to the defaults.
  const saved = JSON.parse(fs.readFileSync(path.join(userData, "config.json"), "utf8"))
  fs.writeFileSync(path.join(userData, "config.json"), JSON.stringify({ ...saved, theme: 7, transparency: 5 }))
  assert.deepEqual(helper.getLook(), { theme: "system", transparency: 0.35 })
})

await run("appearance")
