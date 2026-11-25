// Interview history: delivery metrics, anonymising, saved sessions, Markdown export, settings checks.
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { assert, load, run, test } from "../helpers.mjs"

const { computeMetrics, countFillers } = load("electron/sessions/metrics")
const { redactText, redactDeep, companiesFromJob } = load("electron/sessions/redact")
const { SessionStore, averageScore, sessionTitle } = load("electron/sessions/sessionStore")
const { sessionToMarkdown, formatDate } = load("electron/sessions/markdown")
const { EncryptedStore } = load("electron/secureStore")
const { cleanConfigUpdates } = load("electron/configRules")

const plainCipher = { available: () => false, encrypt: () => Buffer.alloc(0), decrypt: () => "" }
const T0 = Date.UTC(2026, 10, 7, 9, 0, 0)
const at = (sec) => T0 + sec * 1000
const L = (speaker, text, start, end) => ({ speaker, text, startMs: at(start), endMs: at(end) })

// ---------------------------------------------------------------- metrics

test("metrics: fillers in English and Russian, 'like' only as a filler", () => {
  assert.deepEqual(countFillers("Um, so, uhh, I mean, it was kind of basically fine"), { um: 1, uh: 1, "i mean": 1, "kind of": 1, basically: 1 })
  assert.deepEqual(countFillers("I like Go. It was, like, fast"), { like: 1 })
  assert.deepEqual(countFillers("Ну, эм, я как бы типа сделал, вот"), { эм: 1, ну: 1, "как бы": 1, типа: 1, вот: 1 })
  assert.deepEqual(countFillers("Summary: umbrella, human, Ivan"), {}, "no matches inside words")
})

test("metrics: a timed interview gives talk share, answer lengths, latency, fillers, interruptions", () => {
  const lines = [
    L("interviewer", "Tell me about yourself?", 0, 5),
    L("me", "Um, I'm a backend engineer.", 7, 20), // latency 2 s
    L("me", "I mostly work in Go.", 21, 30), // same answer: 7..30 = 23 s
    L("interviewer", "Why are you leaving?", 31, 34),
    L("me", "Growth, basically.", 33.5, 40), // starts 0.5 s before they finish -> interruption; latency negative, ignored
    L("interviewer", "OK, thanks.", 41, 42),
  ]
  const m = computeMetrics(lines)
  assert.equal(m.has_mic, true)
  assert.equal(m.duration_min, 0.7)
  assert.equal(m.questions_asked, 2)
  assert.equal(m.answers.count, 2)
  assert.equal(m.answers.longest_sec, 23)
  assert.equal(m.answers.avg_sec, 14.8)
  assert.equal(m.response_latency_sec, 2)
  assert.equal(m.interruptions, 1)
  assert.equal(m.talk_share, 0.76) // me 13+9+6.5=28.5 s, them 5+3+1=9 s
  assert.deepEqual(m.filler_counts, { um: 1, basically: 1 })
  assert.equal(m.fillers_per_min, 4.2) // 2 fillers / 28.5 s
})

test("metrics: without the mic, the member's numbers are 'unknown', not zero", () => {
  const m = computeMetrics([L("interviewer", "Question one?", 0, 4), L("interviewer", "Question two?", 10, 14)])
  assert.equal(m.has_mic, false)
  assert.equal(m.talk_share, null)
  assert.equal(m.fillers_per_min, null)
  assert.deepEqual(m.answers, { count: 0, avg_sec: null, longest_sec: null })
  assert.equal(m.response_latency_sec, null)
})

test("metrics: lines without timings don't break anything", () => {
  const m = computeMetrics([{ speaker: "interviewer", text: "Hi?" }, { speaker: "me", text: "Hello" }])
  assert.equal(m.duration_min, 0)
  assert.equal(m.questions_asked, 1)
  assert.equal(m.answers.count, 0)
})

// ---------------------------------------------------------------- redaction

test("redact: emails, links, phones, money, self-introductions, companies and names", () => {
  const text =
    "Hi, I'm Aleksei Ivanov, email me at a.ivanov@example.com or +49 151 2345 6789, see https://github.com/al/x. " +
    "Acme Payments offered €85k, I asked for 95k EUR and 300 000 руб. Ask Maria. Date 2026-11-06 stays."
  const out = redactText(text, { companies: ["Acme Payments", "Acme"], names: ["Maria"] })
  for (const leak of ["Aleksei", "Ivanov", "example.com", "151 2345", "github.com", "85", "95", "300 000", "Acme", "Maria"]) {
    assert.ok(!out.includes(leak), `leaked: ${leak}\n${out}`)
  }
  for (const tag of ["[name]", "[email]", "[phone]", "[link]", "[amount]", "[company]"]) assert.ok(out.includes(tag), tag)
  assert.ok(out.includes("2026-11-06"), "dates are not phone numbers")
})

test("redact: Russian self-introduction and deep objects", () => {
  assert.equal(redactText("Меня зовут Алексей, я из Берлина"), "Меня зовут [name], я из Берлина")
  const d = redactDeep({ a: ["mail x@y.io"], b: { c: "I am Bob" }, n: 3, z: null }, {})
  assert.deepEqual(d, { a: ["mail [email]"], b: { c: "I am [name]" }, n: 3, z: null })
})

test("redact: company names guessed from the job description", () => {
  const found = companiesFromJob("About Acme Payments\nAcme Payments is hiring a Senior Go engineer. Join Globex to build. We are remote. Our team...")
  assert.ok(found.includes("Acme Payments"))
  assert.ok(found.includes("Globex"))
  assert.ok(!found.some((f) => f.startsWith("We") || f.startsWith("Our")))
})

// ---------------------------------------------------------------- session store

const DEBRIEF = {
  questions: [
    { question: "Tell me about yourself", answer_summary: "Backend engineer", scores: { structure: 4, relevance: 5, depth: 3 }, better_answer: "Lead with impact." },
    { question: "Why leave?", answer_summary: "Growth", scores: { structure: 3, relevance: 4, depth: 2 }, better_answer: "Be specific." },
  ],
  strengths: ["Clear"],
  improvements: ["Numbers", "Structure", "Pace"],
  thank_you_email: { subject: "Thank you", body: "Thanks for today." },
  next_steps: ["Send email"],
}

function session(id, startedAt, extra = {}) {
  const lines = [L("interviewer", "Tell me about yourself?", 0, 5), L("me", "Um, I'm an engineer.", 6, 12)]
  return { id, startedAt, endedAt: startedAt + 30 * 60000, title: "Acme", lines, shownAnswers: [], metrics: computeMetrics(lines), debriefStatus: "none", ...extra }
}

test("sessions: titles and average score", () => {
  assert.equal(sessionTitle("Acme backend", []), "Acme backend")
  assert.equal(sessionTitle(undefined, [{ speaker: "interviewer", text: "Hi" }, { speaker: "interviewer", text: "Tell me about your last project please" }]), "Tell me about your last project please")
  assert.equal(sessionTitle(undefined, []), "Interview")
  assert.equal(averageScore(DEBRIEF), 3.5)
  assert.equal(averageScore(undefined), null)
  assert.equal(averageScore({ ...DEBRIEF, questions: [] }), null)
})

test("sessions: save, list newest first, index stays in step, delete", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "legion-sess-"))
  const store = new SessionStore(new EncryptedStore(dir, plainCipher), () => at(0))
  store.save(session("s1", at(-3600)))
  store.save(session("s2", at(-60), { debrief: DEBRIEF, debriefStatus: "done" }))
  const list = store.list()
  assert.deepEqual(list.map((s) => s.id), ["s2", "s1"])
  assert.equal(list[0].avgScore, 3.5)
  assert.equal(list[0].questions, 2, "debrief question count wins")
  assert.equal(list[1].questions, 1, "otherwise questions the interviewer asked")
  store.save({ ...store.get("s1"), title: "Renamed" })
  assert.equal(store.list().length, 2, "re-saving doesn't duplicate")
  assert.equal(store.list()[1].title, "Renamed")
  assert.deepEqual(store.progress(), [{ id: "s2", startedAt: at(-60), avgScore: 3.5 }])
  store.delete("s1")
  assert.deepEqual(store.list().map((s) => s.id), ["s2"])
  assert.equal(store.get("s1"), null)
})

test("sessions: retention clean-up deletes only older sessions; 0 keeps forever", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "legion-sess-"))
  const now = at(0)
  const store = new SessionStore(new EncryptedStore(dir, plainCipher), () => now)
  store.save(session("old", now - 100 * 86400000))
  store.save(session("new", now - 10 * 86400000))
  assert.equal(store.cleanup(0), 0)
  assert.equal(store.cleanup(-1), 0)
  assert.equal(store.cleanup(90), 1)
  assert.deepEqual(store.list().map((s) => s.id), ["new"])
  assert.equal(store.get("old"), null)
  assert.ok(!fs.existsSync(path.join(dir, "old.bin")))
})

// ---------------------------------------------------------------- markdown

test("markdown: export has delivery table, debrief, transcript with clock", () => {
  const md = sessionToMarkdown(session("s1", at(0), { debrief: DEBRIEF, debriefStatus: "done" }))
  assert.ok(md.startsWith("# Acme\n"))
  assert.match(md, /\| Your share of talking time \| \d+% \|/)
  assert.match(md, /## Top 3 things to work on\n\n1\. Numbers\n2\. Structure\n3\. Pace/)
  assert.match(md, /### 1\. Tell me about yourself\n\nScores: structure 4\/5 · relevance 5\/5 · depth 3\/5/)
  assert.match(md, /- \[ \] Send email/)
  assert.match(md, /\*\*Subject:\*\* Thank you/)
  assert.match(md, /\[00:00\] \*\*Interviewer:\*\* Tell me about yourself\?/)
  assert.match(md, /\[00:06\] \*\*You:\*\* Um, I'm an engineer\./)
  assert.ok(!md.includes("\n\n\n"))
})

test("markdown: without mic or debrief the export says so and skips empty sections", () => {
  const lines = [L("interviewer", "Hello?", 0, 2)]
  const md = sessionToMarkdown({ ...session("s1", at(0)), lines, metrics: computeMetrics(lines) })
  assert.match(md, /Not recorded \(microphone was off\)/)
  assert.ok(!md.includes("## Questions"))
  assert.match(formatDate(at(0)), /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/)
})

// ---------------------------------------------------------------- settings from the renderer

test("settings: only known, well-formed values get through", () => {
  const out = cleanConfigUpdates({
    sessionToken: "steal",
    accountEmail: "x@y",
    apiProvider: "evil",
    liveScreen: "sometimes",
    liveRegion: { x: 0, y: 0, width: 2, height: 1 },
    historyRetentionDays: 99999,
    livePinnedMode: "../../x",
    activePrepPack: "../p",
    opacity: 0.1,
    theme: "light",
    transparency: 0.9,
    liveNativeLanguage: "R".repeat(100),
    livePlainEnglish: "yes",
    somethingElse: 1,
  })
  assert.deepEqual(out, { liveNativeLanguage: "R".repeat(40), historyRetentionDays: 3650 }, "no fading or colours through the general settings")
  assert.deepEqual(cleanConfigUpdates({ liveNoticeSeen: true }), { liveNoticeSeen: true }, "the first-Listen note can be marked as seen")
  assert.deepEqual(cleanConfigUpdates({ liveNoticeSeen: false }), {}, "...but never back to unseen")
  assert.deepEqual(
    cleanConfigUpdates({
      apiProvider: "anthropic",
      liveScreen: "never",
      liveRegion: { x: 0.1, y: 0.1, width: 0.5, height: 0.5, extra: 1 },
      historyRetentionDays: -5,
      livePinnedMode: "system_design",
      activePrepPack: "",
      autoDebrief: false,
    }),
    {
      apiProvider: "anthropic",
      liveScreen: "never",
      liveRegion: { x: 0.1, y: 0.1, width: 0.5, height: 0.5 },
      historyRetentionDays: -1,
      livePinnedMode: "system_design",
      activePrepPack: "",
      autoDebrief: false,
    }
  )
  assert.deepEqual(cleanConfigUpdates({ liveRegion: null }), { liveRegion: null })
  assert.deepEqual(cleanConfigUpdates({ liveInterviewLanguage: "auto", liveMicDeviceId: "abc123" }), { liveInterviewLanguage: "auto", liveMicDeviceId: "abc123" })
  assert.deepEqual(cleanConfigUpdates({ liveInterviewLanguage: "English", liveMicDeviceId: "x".repeat(300) }), {}, "bad language code and over-long device id are dropped")
  assert.deepEqual(cleanConfigUpdates(null), {})
})

await run("interview history")
