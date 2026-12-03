// Browser tests for the live UI: the real React components in Chromium, with a fake electronAPI.
//   npm run test:ui     (needs: npx playwright install chromium)
// Screenshots of each state go to test-dist/ui/screenshots for a visual check.
import fs from "node:fs"
import path from "node:path"
import { createRequire } from "node:module"
import { assert, test, run } from "../helpers.mjs"

const require = createRequire(import.meta.url)
const esbuild = require("esbuild")
const { chromium } = require("playwright")

const here = path.dirname(new URL(import.meta.url).pathname)
const app = path.resolve(here, "../..")
const out = path.join(app, "test-dist/ui")
const shots = path.join(out, "screenshots")
fs.mkdirSync(shots, { recursive: true })

// ---------- build the page ----------
await esbuild.build({
  entryPoints: [path.join(here, "entry.tsx")],
  bundle: true,
  outfile: path.join(out, "bundle.js"),
  format: "iife",
  jsx: "automatic",
  target: "chrome120",
  define: { "process.env.NODE_ENV": '"development"' },
  nodePaths: (process.env.NODE_PATH || "").split(path.delimiter).filter(Boolean),
  logLevel: "error",
})

// The colour scheme's names (bundled from the app source, so the list exists once).
await esbuild.build({
  entryPoints: [path.join(app, "electron/appearance.ts")],
  bundle: true,
  outfile: path.join(out, "appearance.mjs"),
  format: "esm",
  logLevel: "error",
})
const look = await import(path.join(out, "appearance.mjs"))

/** Tailwind v4 version of tailwind.config.js's colours: every colour follows the scheme's variables. */
function themeColors() {
  const lines = ["--color-white: rgb(var(--fg));", "--color-black: rgb(var(--bg));", "--color-surface: rgb(var(--surface) / var(--panel-alpha, 1));", "--color-raised: rgb(var(--raised));", "--color-code: rgb(var(--code));"]
  for (const f of look.FAMILIES) for (const shade of look.SHADES) lines.push(`--color-${f}-${shade}: rgb(var(--c-${f}-${shade}));`)
  // inline: utilities use the variables where they're applied, so a nested data-theme works (the Look preview).
  return `@theme inline { ${lines.join(" ")} }`
}

/** Tailwind styles for the screenshots, if a Tailwind v4 compiler is around (tests don't need them). */
async function tailwindCss() {
  try {
    const tw = require("tailwindcss")
    if (typeof tw.compile !== "function") return ""
    const twDir = path.dirname(require.resolve("tailwindcss/package.json"))
    const compiler = await tw.compile(`@import "tailwindcss";\n${themeColors()}`, {
      base: twDir,
      loadStylesheet: async (id, base) => {
        const file = id === "tailwindcss" ? path.join(twDir, "index.css") : path.resolve(base, id)
        return { content: fs.readFileSync(file, "utf8"), base: path.dirname(file), path: file }
      },
    })
    const files = [...walk(path.join(app, "src/components/Live")), ...walk(path.join(app, "src/components/Settings")), ...walk(path.join(app, "src/components/shared")), path.join(here, "entry.tsx")]
    const candidates = new Set()
    for (const f of files) for (const t of fs.readFileSync(f, "utf8").split(/[\s"'`{}()<>]+/)) if (t) candidates.add(t)
    return compiler.build([...candidates])
  } catch {
    return ""
  }
}
function* walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.isDirectory()) yield* walk(path.join(dir, e.name))
    else if (/\.tsx?$/.test(e.name)) yield path.join(dir, e.name)
  }
}

fs.writeFileSync(path.join(out, "styles.css"), await tailwindCss())
fs.copyFileSync(path.join(here, "fake-api.js"), path.join(out, "fake-api.js"))
fs.writeFileSync(
  path.join(out, "index.html"),
  `<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" href="styles.css">
<style>body{margin:0;background:#3b4252;font-family:system-ui,sans-serif}</style></head>
<body><div id="root"></div><script src="fake-api.js"></script><script src="bundle.js"></script></body></html>`
)

// ---------- browser ----------
// Fake camera/microphone (a beeping tone) and auto-accepted permission prompts, for the sound check.
const browser = await chromium.launch({ args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", "--autoplay-policy=no-user-gesture-required"] })
const errors = []
async function open(hash = "panel") {
  const page = await browser.newPage({ viewport: { width: 760, height: 900 } })
  page.on("pageerror", (e) => errors.push(e.message))
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()))
  await page.goto(`file://${path.join(out, "index.html")}#${hash}`)
  return page
}
const fake = (page, fn, arg) => page.evaluate(fn, arg)
const calls = (page, name) => page.evaluate((n) => window.__fake.callsOf(n), name)
/** Opens the ⋮ menu on the top bar (Prep, History, Settings, Quit live there). */
async function more(page) {
  if ((await page.getByRole("menu", { name: "More" }).count()) === 0) await page.getByRole("button", { name: "More", exact: true }).click()
  return page.getByRole("menu", { name: "More" })
}
const shot = (page, name) => page.screenshot({ path: path.join(shots, `${name}.png`), fullPage: true })

const LINES = [
  { id: "system:1", source: "system", speaker: "interviewer", text: "Tell me about a migration you led.", final: true, at: 1 },
  { id: "mic:1", source: "mic", speaker: "me", text: "Sure, at my last job...", final: true, at: 2 },
]
const activeState = { active: true, sources: [{ source: "system", status: "live" }, { source: "mic", status: "live" }], lines: LINES }

async function activePanel() {
  const page = await open()
  await fake(page, (s) => window.__fake.set(s), activeState)
  await page.getByTestId("ticker").getByText("Sure, at my last job...").waitFor()
  return page
}

// ---------- tests ----------

test("idle: one bar with Listen, Answer that, and a menu with prep, history and quit; panel size is reported to the window", async () => {
  const page = await open()
  await page.getByRole("button", { name: /^Listen Ctrl\+Alt\+T/ }).waitFor()
  // Not listening: "Answer that" answers what's on the screen.
  await page.getByRole("button", { name: /^Answer that/ }).click()
  assert.equal((await calls(page, "solveScreen")).length, 1)
  assert.equal((await calls(page, "liveAnswer")).length, 0)
  assert.equal(await page.getByTestId("ticker").count(), 0, "no transcript line until it listens")
  assert.equal(await page.getByRole("button", { name: "Stop listening" }).count(), 0, "End shows only while listening")
  const menu = await more(page)
  await menu.getByRole("menuitem", { name: "Prep" }).waitFor()
  await menu.getByRole("menuitem", { name: "History" }).waitFor()
  await shot(page, "01b-menu")
  await menu.getByRole("menuitem", { name: /^Quit/ }).click()
  assert.equal((await calls(page, "quitApp")).length, 1, "a visible way to quit")
  const sizes = await calls(page, "setLivePanelSize")
  assert.ok(sizes.some(([s]) => s.width > 100 && s.height > 10), JSON.stringify(sizes))
  await shot(page, "01-idle")
  await page.close()
})

test("answer: markdown, the native-language line on its own, screen badge, style, thumbs", async () => {
  const page = await activePanel()
  await page.getByRole("button", { name: /^Answer that/ }).click()
  assert.equal((await calls(page, "liveAnswer")).length, 1, "the interviewer spoke: answer them")
  assert.equal((await calls(page, "solveScreen")).length, 0)
  const card = page.getByTestId("answer")
  await card.getByText("I led the Postgres migration.").waitFor()
  assert.equal(await card.locator("strong").first().textContent(), "Short answer:")
  assert.equal((await page.getByTestId("answer-gist").textContent()).trim(), "» Я руководил миграцией на Postgres.")
  assert.ok(!(await page.getByTestId("answer-body").textContent()).includes("Я руководил"), "summary is not repeated in the answer")
  await card.getByText("used screen").waitFor()
  await card.getByText("Behavioral").waitFor()
  await card.getByRole("button", { name: "Suggested answer: helpful" }).click()
  assert.deepEqual(await calls(page, "liveFeedback"), [["answer", 1]])
  assert.equal(await card.getByRole("button", { name: "Suggested answer: helpful" }).getAttribute("aria-pressed"), "true")
  await shot(page, "02-answer")
  await page.close()
})

test("live transcript: one line with the newest words, both sides; full transcript on request", async () => {
  const page = await activePanel()
  await page.getByRole("button", { name: "Stop listening" }).waitFor()
  const ticker = page.getByTestId("ticker")
  await ticker.getByText("You:").waitFor()
  assert.equal(await page.getByTestId("transcript").count(), 0, "the full transcript stays out of the way")
  // Words show while they're still being said (not final yet).
  await fake(page, () =>
    window.__fake.set((s) => ({ lines: [...s.lines, { id: "system:2", source: "system", speaker: "interviewer", text: "And how did you test the cut-over", final: false, at: 3 }] }))
  )
  await ticker.getByText("Interviewer:").waitFor()
  await ticker.getByText("And how did you test the cut-over").waitFor()
  assert.ok((await ticker.boundingBox()).height < 56, "a single line (a second row of words would add another chip row)")
  await page.getByRole("button", { name: "Transcript", exact: true }).click()
  await page.getByTestId("transcript").getByText("Tell me about a migration you led.").waitFor()
  await shot(page, "02b-ticker")
  await page.getByRole("button", { name: "Hide transcript" }).click()
  assert.equal(await page.getByTestId("transcript").count(), 0)
  await page.close()
})

test("smart answer: shows what it's doing, then the answer with sources", async () => {
  const page = await activePanel()
  await page.getByRole("button", { name: /^Smart/ }).click()
  const deep = page.getByTestId("deep")
  await deep.getByText("Searching the web...").first().waitFor()
  await deep.getByText("Consistent hashing with virtual nodes.").waitFor()
  await deep.getByRole("button", { name: "Consistent hashing" }).click()
  assert.deepEqual(await calls(page, "openLink"), [["https://example.com/ch"]])
  await shot(page, "03-smart")
  await page.close()
})

test("quick help: questions to ask, recap, close; clarify hint runs clarify", async () => {
  const page = await activePanel()
  await page.getByRole("button", { name: "Questions to ask them" }).click()
  await page.getByTestId("followups").getByText("How is on-call organised?").waitFor()
  await page.getByTestId("followups").getByText("Team and role").waitFor()
  await page.getByTestId("followups").getByText("What's the biggest tech debt right now?").waitFor()
  await shot(page, "04-followups")
  await page.getByRole("button", { name: "Close Questions you could ask" }).click()
  await page.getByTestId("action-result").waitFor({ state: "detached" })
  assert.deepEqual(await calls(page, "livePanelClose"), [[]])

  await fake(page, () => window.__fake.set({ hints: { clarify: true } }))
  await page.getByTestId("clarify-hint").click()
  await page.getByTestId("clarify-questions").getByText("1. How many users?").waitFor()
  await page.getByTestId("clarify-questions").getByText("Changes the storage choice").waitFor()
  assert.equal(await page.getByTestId("clarify-hint").count(), 0)
  assert.deepEqual(await calls(page, "liveAction"), [["followups"], ["clarify"]])
  await page.close()
})

test("answer style: pick one to fix it, or go back to automatic", async () => {
  const page = await activePanel()
  await page.getByRole("button", { name: /Answer style: .*automatic/ }).click()
  await page.getByRole("option", { name: /Coding/ }).click()
  await page.getByRole("button", { name: "Answer style: Coding (fixed)" }).waitFor()
  await page.getByRole("button", { name: /Answer style/ }).click()
  await page.getByRole("option", { name: /Automatic/ }).click()
  assert.deepEqual(await calls(page, "liveSetMode"), [["coding"], ["auto"]])
  await page.close()
})

test("chat: ask, see the reply with the summary line; slash commands help", async () => {
  const page = await activePanel()
  assert.equal(await page.getByRole("textbox", { name: "Ask anything" }).count(), 0, "the ask box opens on demand")
  await page.getByRole("button", { name: "Type a question" }).click()
  const input = page.getByRole("textbox", { name: "Ask anything" })
  await page.waitForFunction(() => document.activeElement?.getAttribute("aria-label") === "Ask anything")
  await input.fill("what is CQRS?")
  await input.press("Enter")
  await page.getByTestId("chat-reply").getByText("Reply to: what is CQRS?").waitFor()
  await page.getByTestId("chat-reply").getByText("» Ответ").waitFor()
  assert.equal(await input.inputValue(), "")

  await input.fill("/")
  const list = page.getByRole("listbox", { name: "Commands" })
  assert.equal(await list.getByRole("option").count(), 9)
  await input.fill("/ex")
  assert.deepEqual(await list.getByRole("option").allTextContents(), ["/exampleAdd a concrete example to the last answer", "/explainExplain a term the interviewer used"])
  await input.press("ArrowDown")
  await input.press("Tab")
  assert.equal(await input.inputValue(), "/explain ")
  await input.fill("/rec")
  await input.press("Enter")
  const recap = page.getByTestId("action-result")
  await recap.getByText("They asked about your Postgres migration and on-call.").waitFor()
  assert.equal(await recap.getByTestId("recap-questions").getByTitle("Partly answered").count(), 1)
  await recap.getByText("Send the GitHub link").waitFor()
  await recap.getByText("They care about: Reliability, Ownership").waitFor()
  assert.deepEqual(await calls(page, "liveChatSend"), [["what is CQRS?"], ["/recap"]])
  await shot(page, "05-chat")
  await page.getByRole("button", { name: "Clear", exact: true }).last().click()
  assert.deepEqual(await calls(page, "liveChatClear"), [[]])
  await page.close()
})

test("shortcuts: smart answer, answer, and focus the ask box", async () => {
  const page = await activePanel()
  await fake(page, () => window.__fake.fire("deep"))
  await fake(page, () => window.__fake.fire("answer"))
  await fake(page, () => window.__fake.fire("chat"))
  await page.waitForFunction(() => document.activeElement?.getAttribute("aria-label") === "Ask anything")
  assert.equal((await calls(page, "liveDeep")).length, 1)
  assert.equal((await calls(page, "liveAnswer")).length, 1)
  await page.close()
})

test("errors are shown as alerts", async () => {
  const page = await activePanel()
  await fake(page, () => window.__fake.set({ answer: { text: "", status: "error", error: "You've used today's answers." } }))
  await page.getByTestId("answer").getByRole("alert").getByText("You've used today's answers.").waitFor()
  await page.close()
})

test("features that are off don't show up", async () => {
  const page = await open()
  await fake(page, (s) => window.__fake.set({ ...s, features: { screen: false, chat: false, actions: false, deep: false, prep: false, debrief: false, playbooks: false } }), activeState)
  await page.getByTestId("ticker").getByText("Sure, at my last job...").waitFor()
  for (const name of [/^Smart/, "Recap", /Answer style/, "Type a question"]) assert.equal(await page.getByRole("button", { name }).count(), 0, String(name))
  assert.equal(await page.getByRole("textbox", { name: "Ask anything" }).count(), 0)
  await page.getByRole("button", { name: /^Answer that/ }).waitFor()
  const menu = await more(page)
  assert.equal(await menu.getByRole("menuitem", { name: /^Prep/ }).count(), 0, "Prep")
  await menu.getByRole("menuitem", { name: "History" }).waitFor()
  await page.close()
})

test("prep pack: create from files and job description, check stories, use it", async () => {
  const page = await open()
  const sizeBefore = (await calls(page, "setLivePanelSize")).at(-1)[0].height
  await (await more(page)).getByRole("menuitem", { name: "Prep" }).click()
  const sheet = page.getByRole("dialog", { name: "Prep packs" })
  await sheet.getByText("No prep packs yet.").waitFor()
  await page.waitForFunction((h) => window.__fake.callsOf("setLivePanelSize").at(-1)[0].height > h + 100, sizeBefore)
  await sheet.getByRole("button", { name: "+ New prep pack" }).click()
  const create = sheet.getByRole("button", { name: "Create prep pack" })
  assert.equal(await create.isDisabled(), true, "needs a resume or job description")
  await sheet.getByRole("button", { name: "Choose files..." }).click()
  await sheet.getByText("cv.pdf").waitFor()
  await sheet.getByRole("textbox", { name: "Pack name" }).fill("Acme – Senior Backend")
  await sheet.getByRole("textbox", { name: "Job description" }).fill("Acme is hiring a Go engineer.")
  await sheet.getByRole("textbox", { name: "Resume text" }).fill("Jane Doe, Go engineer")
  await create.click()
  await sheet.getByRole("button", { name: "Reading your documents..." }).waitFor()
  await sheet.getByTestId("prep-pack").waitFor()
  const [input] = (await calls(page, "prepCreate"))[0]
  assert.deepEqual(input, {
    name: "Acme – Senior Backend",
    job: "Acme is hiring a Go engineer.",
    notes: "",
    files: [{ name: "cv.pdf", path: "/home/me/cv.pdf" }, { name: "resume.txt", text: "Jane Doe, Go engineer" }],
  })
  await sheet.getByTestId("likely-questions").getByText("Tell me about a migration you led.").waitFor()
  await sheet.getByText("No Kubernetes experience").waitFor()
  assert.deepEqual(await calls(page, "prepSetActive"), [["p1"]], "a new pack is used right away")
  await shot(page, "06-prep-pack")

  await sheet.getByRole("button", { name: /Release conflict/ }).click()
  await sheet.getByRole("textbox", { name: "Release conflict: Result" }).fill("Shipped a week later, zero incidents")
  await sheet.getByRole("button", { name: "Save changes" }).click()
  await sheet.getByText("Saved", { exact: true }).waitFor()
  const [id, patch] = (await calls(page, "prepUpdate"))[0]
  assert.equal(id, "p1")
  assert.equal(patch.stories.find((s) => s.id === "s2").result, "Shipped a week later, zero incidents")

  await sheet.getByRole("button", { name: "← All packs" }).click()
  assert.equal(await sheet.getByRole("radio", { name: "Use Acme – Senior Backend in live answers" }).isChecked(), true)
  await (await more(page)).getByRole("menuitem", { name: "Prep: Acme – Senior Backend" }).waitFor()
  await page.getByRole("button", { name: "More", exact: true }).click()
  await sheet.getByRole("button", { name: "Delete Acme – Senior Backend" }).click()
  await sheet.getByText("No prep packs yet.").waitFor()
  await page.keyboard.press("Escape")
  await sheet.waitFor({ state: "detached" })
  await page.close()
})

test("prep pack: a server error is shown and the form is kept", async () => {
  const page = await open()
  await fake(page, () => (window.__fake.prepError = "You've made 5 prep packs today."))
  await (await more(page)).getByRole("menuitem", { name: "Prep" }).click()
  await page.getByRole("button", { name: "+ New prep pack" }).click()
  await page.getByRole("textbox", { name: "Job description" }).fill("Some job")
  await page.getByRole("button", { name: "Create prep pack" }).click()
  await page.getByRole("alert").getByText("You've made 5 prep packs today.").waitFor()
  assert.equal(await page.getByRole("textbox", { name: "Job description" }).inputValue(), "Some job")
  await page.close()
})

function seedSessions() {
  const now = Date.now()
  const metrics = (mic) => ({
    has_mic: mic,
    duration_min: 31,
    questions_asked: 7,
    talk_share: mic ? 0.62 : null,
    answers: { count: 6, avg_sec: mic ? 74 : null, longest_sec: mic ? 160 : null },
    response_latency_sec: 1.8,
    fillers_per_min: mic ? 3.1 : null,
    filler_counts: mic ? { um: 12, "you know": 4 } : {},
    interruptions: 1,
  })
  const lines = [
    { speaker: "interviewer", text: "Tell me about yourself" },
    { speaker: "me", text: "I'm a backend engineer" },
  ]
  window.__fake.sessions.push(
    { id: "s3", startedAt: now - 3600e3, endedAt: now - 1700e3, title: "Acme final round", lines, shownAnswers: [], metrics: metrics(true), debrief: window.__fake.DEBRIEF, debriefStatus: "done", avgScore: 3.7 },
    { id: "s2", startedAt: now - 5 * 86400e3, endedAt: now - 5 * 86400e3 + 1800e3, title: "Globex screen", lines, shownAnswers: [], metrics: metrics(false), debriefStatus: "error", debriefError: "Limit reached" },
    { id: "s1", startedAt: now - 9 * 86400e3, endedAt: now - 9 * 86400e3 + 1800e3, title: "Initech", lines, shownAnswers: [], metrics: metrics(true), debrief: window.__fake.DEBRIEF, debriefStatus: "done", avgScore: 3.1 }
  )
}

test("history: list with scores and progress; debrief details; copy, export, share, delete", async () => {
  const page = await open()
  await fake(page, seedSessions)
  await (await more(page)).getByRole("menuitem", { name: "History" }).click()
  const sheet = page.getByRole("dialog", { name: "Interview history" })
  await sheet.getByTestId("history-list").getByText("Acme final round").waitFor()
  await sheet.getByRole("img", { name: "Average score went from 3.1 to 3.7" }).waitFor()
  assert.deepEqual(await sheet.getByTestId("history-list").locator("li").evaluateAll((els) => els.map((e) => e.textContent.replace(/\s+/g, " "))).then((t) => t.map((x) => /\d\.\d \/ 5|No debrief/.exec(x)?.[0])), ["3.7 / 5", "No debrief", "3.1 / 5"])
  await shot(page, "07-history")

  await sheet.getByText("Acme final round").click()
  const d = sheet.getByTestId("debrief")
  await d.getByTestId("metrics").getByText("62%").waitFor()
  await d.getByText("74 s").waitFor()
  assert.deepEqual(await d.getByTestId("improvements").locator("li").allTextContents(), ["1. Give numbers for impact", "2. Shorter introduction", "3. Ask about the team"])
  await d.getByRole("button", { name: /Tell me about yourself/ }).click()
  await d.getByText("Lead with the payments migration and its impact.").waitFor()
  await d.getByText("Structure 4/5 · Relevance 5/5 · Depth 3/5").waitFor()
  await d.getByRole("button", { name: "Copy" }).click()
  await d.getByText("Email copied.").waitFor()
  assert.equal(await page.evaluate(() => window.__clipboard), "Subject: Thank you for today\n\nHi Maria,\n\nThank you for the conversation today.")
  await d.getByRole("button", { name: /Transcript/ }).click()
  await d.getByTestId("transcript").getByText("I'm a backend engineer").waitFor()
  await shot(page, "08-debrief")
  await d.getByRole("button", { name: "Save as Markdown" }).click()
  await d.getByText("Saved to /home/me/interview.md").waitFor()
  await d.getByRole("button", { name: "Share anonymously with the Legion" }).click()
  await d.getByRole("button", { name: "Shared" }).waitFor()
  assert.deepEqual(await calls(page, "historyShare"), [["s3"]])
  await d.getByRole("button", { name: "Delete" }).click()
  await sheet.getByTestId("history-list").waitFor()
  assert.equal(await sheet.getByText("Acme final round").count(), 0)
  await page.close()
})

test("history: a failed debrief can be written again; no mic means no speaking feedback", async () => {
  const page = await open()
  await fake(page, seedSessions)
  await (await more(page)).getByRole("menuitem", { name: "History" }).click()
  const sheet = page.getByRole("dialog", { name: "Interview history" })
  await sheet.getByText("Globex screen").click()
  await sheet.getByRole("alert").getByText(/Limit reached/).waitFor()
  await sheet.getByText(/Turn on "Also transcribe my microphone"/).waitFor()
  await sheet.getByRole("button", { name: "Write debrief" }).click()
  await sheet.getByTestId("improvements").waitFor()
  assert.deepEqual(await calls(page, "historyDebrief"), [["s2"]])
  await sheet.getByRole("button", { name: "Write the debrief again" }).waitFor()
  await page.close()
})

test("after stopping: the saved interview and its debrief can be opened from the panel", async () => {
  const page = await open()
  await fake(page, seedSessions)
  await fake(page, (lines) => window.__fake.set({ active: false, lines, session: { id: "s3", debriefStatus: "running" } }), LINES)
  await page.getByTestId("session-status").getByText("Interview saved. Writing your debrief...").waitFor()
  await fake(page, () => window.__fake.set({ session: { id: "s3", debriefStatus: "done" } }))
  await page.getByTestId("session-status").getByText("Your debrief is ready.").waitFor()
  await page.getByTestId("session-status").getByRole("button", { name: "Open" }).click()
  await page.getByRole("dialog", { name: "Interview history" }).getByTestId("debrief").getByText("Acme final round").waitFor()
  await page.close()
})

test("settings: language, simple English, screen area, history", async () => {
  const page = await open("settings")
  const value = async () => JSON.parse(await page.getByTestId("value").textContent())
  // The translation line: a plain list with "Off" first, and a box only for another language.
  assert.equal(await page.getByRole("combobox", { name: "Translation line under answers" }).inputValue(), "Russian")
  await page.getByRole("combobox", { name: "Translation line under answers" }).selectOption("__other")
  await page.getByRole("textbox", { name: "Other language" }).fill("Georgian")
  assert.equal((await value()).liveNativeLanguage, "Georgian")
  await page.getByRole("combobox", { name: "Translation line under answers" }).selectOption("")
  assert.equal((await value()).liveNativeLanguage, "", "Off")
  await page.getByRole("combobox", { name: "Translation line under answers" }).selectOption("Ukrainian")
  await page.getByRole("checkbox", { name: /Simple English/ }).check()
  await page.getByRole("button", { name: "Watch only part of the screen..." }).click()
  await page.getByRole("button", { name: "Use the whole screen" }).waitFor()
  assert.deepEqual(await calls(page, "liveSelectRegion"), [[]])
  await page.getByRole("combobox", { name: "Use my screen in answers" }).selectOption("never")
  assert.equal(await page.getByRole("button", { name: /Change watched area|Use the whole screen/ }).count(), 0)
  await page.getByRole("checkbox", { name: /Write a debrief/ }).waitFor()
  await page.getByRole("combobox", { name: "Keep saved interviews for" }).selectOption("-1")
  assert.equal(await page.getByRole("checkbox", { name: /Write a debrief/ }).count(), 0, "no debriefs if nothing is saved")
  assert.equal(await page.getByRole("combobox", { name: "Interview language" }).inputValue(), "en", "English by default")
  await page.getByRole("combobox", { name: "Interview language" }).selectOption("auto")
  assert.deepEqual(await value(), {
    liveNativeLanguage: "Ukrainian",
    livePlainEnglish: true,
    liveScreen: "never",
    historyRetentionDays: -1,
    autoDebrief: true,
    liveInterviewLanguage: "auto",
    liveMicDeviceId: "",
    hasRegion: true,
  })
  await shot(page, "09-settings")
  await page.close()
})

test("settings: pick a microphone and check that both sides can be heard", async () => {
  const page = await open("settings")
  const value = async () => JSON.parse(await page.getByTestId("value").textContent())
  const mic = page.getByRole("combobox", { name: "Microphone" })
  await page.waitForFunction(() => document.querySelector('select[aria-label="Microphone"]').options.length > 1)
  const ids = await mic.locator("option").evaluateAll((os) => os.map((o) => o.value))
  assert.equal(ids[0], "", "default microphone first")
  await mic.selectOption(ids[1])
  assert.equal((await value()).liveMicDeviceId, ids[1])

  await page.getByRole("button", { name: "Test sound" }).click()
  await page.getByTestId("sound-mic").getByText("We can hear you.").waitFor({ timeout: 10000 })
  // Headless Chromium has no call audio to share: the test explains what to do instead of hanging.
  await page.getByTestId("sound-system").locator("p").first().waitFor()
  assert.match(await page.getByTestId("sound-system").textContent(), /Call audio is coming through|Couldn't capture the call audio|Play a video/)
  await page.getByRole("button", { name: /^Stop/ }).click()
  await page.getByRole("button", { name: "Test sound" }).waitFor()
  await shot(page, "10-sound-check")
  await page.close()
})

test("long answers: the scroll shortcuts scroll the page, or the long box on it", async () => {
  const page = await open("scroll")
  await page.setViewportSize({ width: 760, height: 600 })
  await page.getByTestId("tall").waitFor()
  assert.equal(await page.evaluate(() => window.__legionScroll(-1)), false, "already at the top: nothing to do")
  assert.equal(await page.evaluate(() => window.__legionScroll(1)), true)
  assert.ok((await page.evaluate(() => document.scrollingElement.scrollTop)) > 300)
  for (let i = 0; i < 10; i++) await page.evaluate(() => window.__legionScroll(1))
  assert.equal(await page.evaluate(() => window.__legionScroll(1)), false, "at the bottom: nothing to do")
  await page.mouse.move(300, 300)
  await page.mouse.wheel(0, -600)
  await page.waitForFunction(() => document.scrollingElement.scrollTop < 2400)
  await page.close()
})

test("long answers: when only a code box is long, the shortcuts scroll the box", async () => {
  const page = await open("scrollbox")
  await page.setViewportSize({ width: 760, height: 500 })
  await page.getByTestId("box").waitFor()
  assert.equal(await page.evaluate(() => window.__legionScroll(1)), true)
  assert.ok((await page.evaluate(() => document.querySelector("[data-testid=box]").scrollTop)) > 100)
  assert.equal(await page.evaluate(() => window.__legionScroll(-1)), true)
  assert.equal(await page.evaluate(() => document.querySelector("[data-testid=box]").scrollTop), 0)
  await page.close()
})

test("shortcuts in Settings: defaults that don't clash with coding, record, warn, refuse duplicates, reset", async () => {
  const page = await open("shortcuts")
  const chip = (label) => page.getByRole("button", { name: `Shortcut for ${label}` })
  await chip("Take a screenshot").waitFor()
  assert.equal(await chip("Take a screenshot").innerText(), "Ctrl+Alt+P")
  assert.equal(await chip("Scroll the answer down").innerText(), "Ctrl+Alt+↓")
  assert.equal(await chip("Move the window down").innerText(), "Ctrl+Alt+Shift+↓")
  assert.equal(await chip("Bigger text").innerText(), "Ctrl++")
  assert.equal(await chip("Smaller text").innerText(), "Ctrl+-")
  assert.equal(await chip("Normal text size").innerText(), "Ctrl+0")
  // Text size uses the browser's zoom keys on purpose, and says so; nothing else needed while coding is taken.
  await page.getByText("Ctrl+= zooms in, in Chrome, Edge and VS Code").waitFor()
  const all = await page.evaluate(() => window.electronAPI.getShortcuts())
  for (const item of all.items) {
    if (!item.id.startsWith("zoom")) assert.ok(!item.warning, `default for ${item.id} has a warning: ${item.warning}`)
    assert.ok(!/^Control\+(Shift\+)?(Up|Down|Left|Right|Enter|[A-Z])$/.test(item.accelerator), `${item.id} uses an editing key`)
  }
  await shot(page, "shortcuts")

  // Record a new key for screenshots. While recording, the shortcuts are paused.
  await chip("Take a screenshot").click()
  assert.equal(await chip("Take a screenshot").innerText(), "Press keys...")
  assert.equal((await calls(page, "pauseShortcuts")).length, 1)
  await page.keyboard.press("Control+Alt+KeyY")
  await page.getByText("Ctrl+Alt+Y types > on Hungarian, ü on US-International keyboards").waitFor()
  assert.equal(await chip("Take a screenshot").innerText(), "Ctrl+Alt+Y")
  assert.deepEqual(await page.evaluate(() => window.__fake.savedShortcuts()), { screenshot: "Control+Alt+Y" })
  await page.getByRole("button", { name: "Back to Ctrl+Alt+P" }).click()
  await page.waitForFunction(() => Object.keys(window.__fake.savedShortcuts()).length === 0)

  // A key another action has is refused, and recording goes on.
  await chip("Start over").click()
  await page.keyboard.press("Control+Alt+KeyH")
  await page.getByText('Already used for "Show or hide the window".').waitFor()
  assert.equal(await chip("Start over").innerText(), "Press keys...")
  // A plain letter would break typing.
  await page.keyboard.press("KeyK")
  await page.getByText("Add Ctrl or Alt: on its own, the K key would stop typing for every other app.").waitFor()
  // Esc cancels (and doesn't close anything); the old key stays.
  await page.keyboard.press("Escape")
  assert.equal(await chip("Start over").innerText(), "Ctrl+Alt+R")
  assert.ok((await calls(page, "resumeShortcuts")).length >= 1)

  // Backspace turns one off; another app owning a key is shown.
  await chip("Smart answer").click()
  await page.keyboard.press("Backspace")
  await page.waitForFunction(() => window.__fake.savedShortcuts().liveDeep === "")
  assert.equal(await chip("Smart answer").innerText(), "Off")
  await page.evaluate(() => (window.__fake.takenKeys = ["Control+Alt+F9"]))
  await chip("Answer that").click()
  await page.keyboard.press("Control+Alt+F9")
  await page.getByText("Ctrl+Alt+F9 is taken by another program. Windows doesn't say which; running now and known for global shortcuts: ShareX.").waitFor()

  await page.getByRole("button", { name: "Reset all to defaults" }).click()
  await page.waitForFunction(() => Object.keys(window.__fake.savedShortcuts()).length === 0)
  assert.equal(await chip("Smart answer").innerText(), "Ctrl+Alt+D")
  assert.equal(await chip("Answer that").innerText(), "Ctrl+Alt+J")
  await page.close()
})

test("Settings window: tabs, every shortcut explained and recordable, save and close, log out", async () => {
  const page = await open("settingswindow")
  await page.setViewportSize({ width: 640, height: 860 })
  await page.getByTestId("settings-window").waitFor()
  assert.deepEqual(await page.getByRole("tab").allInnerTexts(), ["Shortcuts", "Live mode", "AI models", "Look", "Account"])
  // Shortcuts first, each with what it does.
  await page.getByText(/Captures the screen the overlay is on/).waitFor()
  await page.getByText("Scrolls a long answer without clicking into the window.").first().waitFor()
  const all = await page.evaluate(() => window.electronAPI.getShortcuts())
  for (const item of all.items) assert.ok(item.description && item.description.length > 20, `${item.id} is explained`)
  await shot(page, "settings-window")
  // Clicking a key records a new one; it doesn't run the action.
  await page.getByRole("button", { name: "Shortcut for Show or hide the window" }).click()
  assert.equal((await calls(page, "pauseShortcuts")).length, 1)
  await page.keyboard.press("Control+Alt+F7")
  await page.waitForFunction(() => window.__fake.savedShortcuts().toggleWindow === "Control+Alt+F7")
  assert.equal((await calls(page, "toggleMainWindow")).length, 0)

  await page.getByRole("tab", { name: "Live mode" }).click()
  await page.getByText("Suggest an answer automatically").waitFor()
  await page.getByRole("tab", { name: "AI models" }).click()
  await page.getByRole("button", { name: /^OpenAI/ }).click()
  await page.getByRole("button", { name: "gpt-5.6-sol" }).first().click()
  await page.getByRole("button", { name: "Save" }).click()
  await page.waitForFunction(() => window.__fake.callsOf("closeSettings").length === 1)
  const saved = (await calls(page, "updateConfig")).at(-1)[0]
  assert.equal(saved.apiProvider, "openai")
  assert.equal(saved.solutionModel, "gpt-5.6-sol")
  assert.equal(saved.extractionModel, "gpt-5.6-sol", "one model reads and solves")
  assert.equal(saved.debuggingModel, "gpt-5.6-terra")

  await page.getByRole("tab", { name: "Account" }).click()
  await page.getByText("member@legion.test").waitFor()
  await page.getByText("Legionary", { exact: true }).waitFor()
  await page.getByRole("button", { name: "Privacy policy" }).waitFor()
  await page.getByRole("button", { name: "Terms of use" }).waitFor()
  assert.equal(await page.getByTestId("allowance").locator("p").innerText(), "AI this month: 1.2M of 5M tokens · renews 1 December")
  assert.equal(await page.getByTestId("credits").innerText(), "Legion Credits: 500 · 500 unlock 13 December")
  assert.equal(await page.getByLabel("Your invite link").inputValue(), "https://wallet.example/r/ABCD2345")
  await page.getByText("Friends joined: 1 · 1 still unlocking").waitFor()
  await shot(page, "settings-account")
  await page.getByRole("button", { name: "Copy the log" }).click()
  await page.getByText("Copied the last 120 lines of the log.").waitFor()
  await page.getByRole("button", { name: "Open the log file" }).click()
  assert.equal((await calls(page, "openLog")).length, 1)
  await page.getByRole("button", { name: "Log out" }).click()
  await page.waitForFunction(() => window.__fake.callsOf("logout").length === 1)
  await page.close()
})

test("window size includes an open menu, so the gear menu is never cut off", async () => {
  const page = await open("measure")
  await page.locator("#measured").waitFor()
  const size = await page.evaluate(() => window.__measure(document.getElementById("measured")))
  assert.ok(size.height >= 344, `height ${size.height} covers the menu`)
  assert.ok(size.width >= 420, `width ${size.width} covers the menu`)
  await page.close()
})

test("gear menu: opens Settings; nothing in it runs an interview action", async () => {
  const page = await open("gear")
  await page.getByTestId("gear-menu").waitFor()
  const labels = await page.getByTestId("gear-menu").getByRole("button").allInnerTexts()
  for (const l of labels) assert.ok(!/screenshot|toggle|start over|solve/i.test(l), l)
  await page.getByRole("button", { name: /Settings and shortcuts/ }).click()
  assert.equal((await calls(page, "openSettings")).length, 1)
  await page.close()
})

// ---------- Look: colour scheme and transparency ----------
const hasCss = () => fs.statSync(path.join(out, "styles.css")).size > 0
const rootLook = (page) =>
  page.evaluate(() => ({ theme: document.documentElement.dataset.theme, alpha: document.documentElement.style.getPropertyValue("--panel-alpha") }))
const bgOf = (page, id) => page.getByTestId(id).evaluate((el) => getComputedStyle(el).backgroundColor)

test("look: almost solid dark by default; transparency fades the panel, never the text", async () => {
  const page = await activePanel()
  await page.waitForFunction(() => document.documentElement.dataset.theme === "dark")
  assert.deepEqual(await rootLook(page), { theme: "dark", alpha: "0.95" }, "default: dark (computer is dark), 5% see-through")
  const textColor = () => page.getByTestId("ticker").getByText("Sure, at my last job...").evaluate((el) => getComputedStyle(el).color)
  const before = await textColor()
  if (hasCss()) assert.equal(await bgOf(page, "live-bar"), "rgba(18, 18, 20, 0.95)")
  await shot(page, "look-dark-default")

  // The fade shortcut / Settings slider changes it; the overlay follows at once.
  await page.evaluate(() => window.electronAPI.setAppearance({ transparency: 0.3 }))
  await page.waitForFunction(() => document.documentElement.style.getPropertyValue("--panel-alpha") === "0.7")
  if (hasCss()) assert.equal(await bgOf(page, "live-bar"), "rgba(18, 18, 20, 0.7)")
  assert.equal(await textColor(), before, "text colour doesn't change with transparency")
  assert.equal(await page.getByTestId("live-panel").evaluate((el) => getComputedStyle(el).opacity), "1")
  await page.evaluate(() => window.electronAPI.setAppearance({ transparency: 0.9 }))
  await page.waitForFunction(() => document.documentElement.style.getPropertyValue("--panel-alpha") === "0.65")
  await shot(page, "look-dark-most-see-through")
  await page.close()
})

test("look: light and high-contrast schemes recolour the panel, and 'Match my computer' follows the system", async () => {
  const page = await activePanel()
  await page.evaluate(() => window.electronAPI.setAppearance({ theme: "light" }))
  await page.waitForFunction(() => document.documentElement.dataset.theme === "light")
  if (hasCss()) {
    assert.equal(await bgOf(page, "live-bar"), "rgba(250, 250, 250, 0.95)")
    const you = await page.getByTestId("ticker").evaluate((el) => getComputedStyle(el).color)
    assert.match(you, /^rgb\(17, 17, 20\)|^rgba\(17, 17, 20/, "dark text on the light panel")
  }
  await shot(page, "look-light")
  await page.evaluate(() => window.electronAPI.setAppearance({ theme: "contrast" }))
  await page.waitForFunction(() => document.documentElement.dataset.theme === "contrast")
  if (hasCss()) assert.equal(await bgOf(page, "live-bar"), "rgba(0, 0, 0, 0.95)")
  await shot(page, "look-contrast")

  await page.evaluate(() => window.electronAPI.setAppearance({ theme: "system" }))
  await page.waitForFunction(() => document.documentElement.dataset.theme === "dark")
  await fake(page, () => window.__fake.setOsDark(false))
  await page.waitForFunction(() => document.documentElement.dataset.theme === "light")
  await page.close()
})

test("Settings → Look: pick a scheme, slide the transparency, see the preview and a readability note", async () => {
  const page = await open("look")
  await page.getByTestId("look-settings").waitFor()
  const radios = page.getByRole("radio")
  // The label is the first line of each choice (read from the page, so it works with or without the styles).
  const labels = await radios.evaluateAll((els) => els.map((el) => el.querySelector("span:not([aria-hidden]) > span")?.textContent))
  assert.deepEqual(labels, ["Match my computer", "Dark", "Light", "High contrast"])
  assert.equal(await page.getByRole("radio", { name: /Match my computer/ }).getAttribute("aria-checked"), "true")
  assert.equal(await page.getByTestId("transparency-value").innerText(), "5%")
  await page.getByText("All text stays readable over any window behind the overlay.").waitFor()
  // The Settings window itself is solid, whatever the transparency.
  assert.equal((await rootLook(page)).alpha, "1")
  await shot(page, "look-settings")

  await page.getByRole("radio", { name: /^Light/ }).click()
  await page.waitForFunction(() => window.__fake.look().theme === "light")
  assert.deepEqual((await calls(page, "setAppearance")).at(-1)[0], { theme: "light" })
  await page.waitForFunction(() => document.documentElement.dataset.theme === "light")
  assert.equal(await page.getByTestId("look-preview-panel").getAttribute("data-theme"), "light")

  const slider = page.getByLabel("Transparency")
  assert.equal(await slider.getAttribute("max"), "35", "capped where main text stays readable over any screen")
  await slider.fill("30")
  await page.waitForFunction(() => window.__fake.look().transparency === 0.3)
  await page.getByTestId("transparency-value").getByText("30%").waitFor()
  await page.getByText(/Grey hint text gets hard to read/).waitFor()
  assert.equal(await page.getByTestId("look-preview-panel").evaluate((el) => el.style.getPropertyValue("--panel-alpha")), "0.7")
  await shot(page, "look-settings-light-30")
  await slider.fill("0")
  await page.getByTestId("transparency-value").getByText("Solid").waitFor()
  await page.getByText("All text stays readable over any window behind the overlay.").waitFor()
  await page.close()
})

test("too old for the server: a please-update screen that downloads, then restarts into the update", async () => {
  const page = await open("update-required")
  await page.getByTestId("update-required").waitFor()
  await page.getByText(/\(1\.7\.0\) is no longer supported/).waitFor()
  await page.getByRole("button", { name: "Download the new version" }).click()
  assert.equal((await calls(page, "openUpdateDownload")).length, 1)
  await fake(page, () => window.__fake.setUpdate({ state: "downloading", version: "1.8.0", percent: 30 }))
  await page.getByText("Downloading version 1.8.0 (30%)...").waitFor()
  assert.equal(await page.getByRole("button", { name: "Download the new version" }).count(), 0, "no button while it downloads")
  await fake(page, () => window.__fake.setUpdate({ state: "ready", version: "1.8.0" }))
  await page.getByRole("button", { name: "Restart and update" }).click()
  assert.equal((await calls(page, "installUpdate")).length, 1)
  await shot(page, "update-required")
  await page.close()
})

test("updates: Settings says when a new version is ready (Windows) or out (Mac); nothing covers the overlay", async () => {
  const page = await open("settingswindow")
  await page.getByTestId("settings-window").waitFor()
  assert.equal(await page.getByTestId("update-line").count(), 0, "nothing while there's no update")
  await fake(page, () => window.__fake.setUpdate({ state: "downloading", version: "1.7.1", percent: 42 }))
  await page.getByText("Downloading version 1.7.1 (42%)...").waitFor()
  await fake(page, () => window.__fake.setUpdate({ state: "ready", version: "1.7.1" }))
  await page.getByText("Version 1.7.1 is ready. It installs when you quit the app.").waitFor()
  await page.getByRole("button", { name: "Restart now" }).click()
  assert.equal((await calls(page, "installUpdate")).length, 1)
  await fake(page, () => window.__fake.setUpdate({ state: "download", version: "1.7.1", url: "https://github.com/x/y/releases/tag/v1.7.1" }))
  await page.getByRole("button", { name: "Download" }).click()
  assert.equal((await calls(page, "openUpdateDownload")).length, 1)
  await shot(page, "settings-update")
  await page.close()

  const overlay = await open()
  await fake(overlay, () => window.__fake.setUpdate({ state: "ready", version: "1.7.1" }))
  assert.equal(await overlay.getByText(/1\.7\.1/).count(), 0, "the overlay shows nothing about updates")
  await overlay.close()
})

test("first Listen: a one-time note says what is sent where and that the other side may need to be told", async () => {
  const page = await open()
  await fake(page, () => (window.__fake.config().liveNoticeSeen = false))
  await page.getByRole("button", { name: /^Listen/ }).click()
  const note = page.getByRole("dialog", { name: "Before you listen" })
  await note.getByText(/to an AI service \(Google or OpenAI\)/).waitFor()
  await note.getByText(/tell the other people on the call, or ask them/).waitFor()
  assert.equal((await calls(page, "liveStart")).length, 0, "nothing starts before the note is accepted")
  await shot(page, "live-consent")
  await note.getByRole("button", { name: "Not now" }).click()
  assert.equal(await page.getByTestId("live-consent").count(), 0)
  await page.getByRole("button", { name: /^Listen/ }).click()
  await note.getByRole("button", { name: "Privacy policy" }).click()
  await page.waitForFunction(() => window.__fake.callsOf("openLink").some((c) => c[0] === "https://legion.test/privacy"))
  await note.getByRole("button", { name: "Start listening" }).click()
  await page.waitForFunction(() => window.__fake.callsOf("liveStart").length === 1)
  assert.deepEqual((await calls(page, "updateConfig")).at(-1)[0], { liveNoticeSeen: true })
  await page.close()
})

test("no errors in the browser console", async () => {
  assert.equal(errors.length, 0, `console errors: ${JSON.stringify(errors).slice(0, 600)}`)
})

await run("live UI (Chromium)")
await browser.close()
