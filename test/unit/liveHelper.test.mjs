// Live mode end to end inside the main process: fake call audio sockets and a scripted
// Legion server. Checks what reaches the server and what the member sees.
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { assert, load, run, test, sleep, until, scriptedFetch, sseResponse, jsonResponse, FakeSocket, say } from "../helpers.mjs"

const { LiveHelper } = load("electron/live/liveHelper")
const { configHelper } = load("electron/ConfigHelper")
const { ScreenContext } = load("electron/live/screenContext")
const { PrepManager } = load("electron/prep/prepManager")
const { SessionStore } = load("electron/sessions/sessionStore")
const { EncryptedStore } = load("electron/secureStore")

const plain = { available: () => false, encrypt: () => Buffer.alloc(0), decrypt: () => "" }
const ALL_FEATURES = { screen: true, chat: true, actions: true, deep: true, prep: true, debrief: true, debrief_share: true, playbooks: true }

const DEBRIEF = {
  questions: [{ question: "Tell me about yourself", answer_summary: "I'm Anna, at Acme", scores: { structure: 4, relevance: 4, depth: 3 }, better_answer: "Email anna@acme.io" }],
  strengths: ["Calm"],
  improvements: ["Use numbers", "Shorter intro", "Ask more"],
  thank_you_email: { subject: "Thanks", body: "Thank you, Acme team" },
  next_steps: ["Follow up"],
}

let answerSeq = 0
/** The pretend Legion server. `opts.fail` maps an action to an HTTP status. */
function legionServer(opts = {}) {
  return scriptedFetch(async (req) => {
    if (req.path === "/v1/feedback" || req.path === "/v1/debrief/share") return jsonResponse({ ok: true })
    if (req.path !== "/v1/live/assist") return undefined
    const action = req.body.action
    if (opts.fail?.[action]) return jsonResponse({ error: { message: `${action} is over today's limit` } }, opts.fail[action])
    const id = `ans_${++answerSeq}`
    const meta = {
      meta: {
        answer_id: id,
        action,
        mode: req.body.playbook && req.body.playbook !== "auto" ? req.body.playbook : "behavioral",
        mode_auto: !req.body.playbook || req.body.playbook === "auto",
        mode_confident: true,
        playbook: "behavioral",
        version: "behavioral@3",
        screen: Boolean(req.body.screen),
      },
    }
    if (action === "answer" || action === "chat") {
      const text = action === "chat" ? `Chat reply to: ${req.body.question}` : "Say: I led the Postgres migration."
      return sseResponse([meta, ...text.match(/.{1,8}/g).map((d) => ({ delta: d })), { done: true, answer_id: id }], { delayMs: opts.delayMs || 0 })
    }
    if (action === "deep") {
      return sseResponse(
        [meta, { stage: "thinking" }, { stage: "searching the web" }, { sources: [{ title: "Docs", url: "https://example.com" }] }, { delta: "Deeper answer." }, { done: true, answer_id: id }],
        { delayMs: opts.deepDelayMs || 0 }
      )
    }
    // Same shapes as server/src/schemas.ts.
    const results = {
      recap: { summary: "They asked about Postgres.", questions: [{ question: "Postgres?", status: "answered" }], promises: [], interviewer_focus: ["databases"] },
      followups: { groups: [{ title: "Team and role", questions: ["How is on-call organised?"] }] },
      clarify: { questions: [{ question: "What scale?", why: "Sets the design" }] },
      debrief: DEBRIEF,
    }
    if (results[action]) return jsonResponse({ ok: true, action, answer_id: id, result: results[action] })
    return jsonResponse({ error: { message: "unknown action" } }, 400)
  })
}

function setConfig(extra = {}) {
  configHelper.updateConfig({
    sessionToken: "tok_test",
    liveAutoAnswer: true,
    liveProfile: "",
    liveNativeLanguage: "",
    livePlainEnglish: false,
    liveScreen: "smart",
    liveRegion: null,
    livePinnedMode: "auto",
    historyRetentionDays: 90,
    autoDebrief: true,
    activePrepPack: "",
    ...extra,
  })
}

function world({ features = ALL_FEATURES, server = legionServer(), screen = true, prepResult, deps = {} } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "legion-live-"))
  const sockets = []
  const states = []
  const captures = { n: 0 }
  const prep = new PrepManager(new EncryptedStore(path.join(dir, "prep"), plain), {
    assist: async () => ({ result: prepResult || { resume_text: "Led the Postgres migration at Acme.", stories: [{ title: "Release conflict", competency: "Conflict", situation: "PM wanted to ship early", task: "Agree", action: "Showed data", result: "Shipped safely" }], likely_questions: [], gaps: [] } }),
  })
  const sessions = new SessionStore(new EncryptedStore(path.join(dir, "sessions"), plain))
  const live = new LiveHelper({
    send: (s) => states.push(s),
    getProblemContext: () => "",
    createSocket: (url, headers) => {
      const s = new FakeSocket(url, headers)
      sockets.push(s)
      return s
    },
    getSession: async (source) => ({ client_secret: `ek_${source}`, url: "wss://realtime.test", model: "m", session: { type: "transcription" } }),
    autoAnswerDelayMs: 15,
    finalizeDelayMs: 40,
    screen: screen
      ? new ScreenContext(async () => {
          captures.n++
          return { jpeg: Buffer.from("jpg"), hashPixels: { data: new Uint8Array(9 * 8 * 4), width: 9, height: 8 } }
        })
      : null,
    prep,
    sessions,
    fetchImpl: server,
    getAccount: async () => ({ features, playbooks: [{ id: "behavioral", name: "Behavioral" }, { id: "coding", name: "Coding" }] }),
    ...deps,
  })
  const assistCalls = (action) => server.calls.filter((c) => c.path === "/v1/live/assist" && (!action || c.body.action === action))
  return { live, sockets, states, server, prep, sessions, captures, assistCalls }
}

async function startLive(w, sources = ["system", "mic"]) {
  const res = await w.live.start(sources)
  assert.equal(res.ok, true, res.error)
  for (const s of w.sockets) s.open()
  const system = w.sockets.find((s) => s.headers.authorization === "Bearer ek_system")
  const mic = w.sockets.find((s) => s.headers.authorization === "Bearer ek_mic")
  await until(() => w.live.getState().features.deep !== undefined, 1000, "account features")
  return { system, mic }
}

// ---------------------------------------------------------------- tests

test("start: needs login and an audio source; opens one socket per source", async () => {
  setConfig({ sessionToken: "" })
  const w = world()
  assert.deepEqual(await w.live.start(["system"]), { ok: false, error: "Please log in first." })
  setConfig()
  assert.equal((await w.live.start(["speaker"])).ok, false)
  const { system, mic } = await startLive(w)
  assert.ok(system && mic)
  const state = w.live.getState()
  assert.equal(state.active, true)
  assert.deepEqual(state.playbooks.map((p) => p.id), ["behavioral", "coding"])
  assert.equal(state.mode.pinned, "auto")
  w.live.stop()
})

test("start: if the server refuses transcription, live mode stays off with the reason", async () => {
  setConfig()
  const w = world()
  const live = new LiveHelper({
    send: () => {},
    getProblemContext: () => "",
    createSocket: () => { throw new Error("no") },
    getSession: async () => { throw new Error("You've started live mode 40 times today.") },
    getAccount: async () => ({ features: {} }),
    sessions: w.sessions,
  })
  const res = await live.start(["system"])
  assert.equal(res.ok, false)
  assert.match(res.error, /40 times/)
  assert.equal(live.getState().active, false)
  live.stop()
  await sleep(60)
  assert.deepEqual(w.sessions.list(), [], "no empty session saved")
})

test("auto answer: a question gets one streamed answer with prep excerpt and screen", async () => {
  setConfig()
  const w = world()
  const pack = await w.prep.create({ name: "Acme", job: "Acme uses Postgres.", notes: "", files: [] })
  setConfig({ activePrepPack: pack.id })
  const { system } = await startLive(w)
  say(system, "So tell me,")
  say(system, "how did you handle a conflict with a product manager?")
  await until(() => w.live.getState().answer.status === "done", 2000, "answer")
  const calls = w.assistCalls("answer")
  assert.equal(calls.length, 1, "the fuller question is answered once")
  const body = calls[0].body
  assert.equal(body.transcript.at(-1).text, "how did you handle a conflict with a product manager?")
  assert.equal(body.playbook, "auto")
  assert.match(body.docs, /Release conflict/, "prep story found by the question")
  assert.deepEqual(body.screen, { data: Buffer.from("jpg").toString("base64"), media_type: "image/jpeg" }, "first screen goes along")
  assert.equal(calls[0].headers.authorization, "Bearer tok_test")
  const s = w.live.getState()
  assert.equal(s.answer.text, "Say: I led the Postgres migration.")
  assert.equal(s.answer.question, "how did you handle a conflict with a product manager?")
  assert.equal(s.answer.screen, true)
  assert.equal(s.answer.version, "behavioral@3")
  assert.deepEqual(s.mode, { current: "behavioral", auto: true, confident: true, pinned: "auto" })
  assert.deepEqual(s.prepPack, { id: pack.id, name: "Acme" })

  // Same screen again: not re-sent; previous mode is passed on for hysteresis.
  say(system, "And what would you do differently?")
  await until(() => w.assistCalls("answer").length === 2 && w.live.getState().answer.status === "done", 2000, "second answer")
  const second = w.assistCalls("answer")[1].body
  assert.equal(second.screen, undefined)
  assert.equal(second.previous_mode, "behavioral")
  w.live.stop()
})

test("one answer on screen: Answer that replaces a screenshot answer; none pops up automatically over one", async () => {
  setConfig()
  const screenshot = { shown: true, hidden: 0 }
  const w = world({ deps: { screenshotAnswerShown: () => screenshot.shown, hideScreenshotAnswer: () => { screenshot.hidden++; screenshot.shown = false } } })
  const { system } = await startLive(w)
  say(system, "How would you scale this service?")
  await sleep(60)
  assert.equal(w.assistCalls("answer").length, 0, "no automatic answer over the screenshot answer")
  assert.equal(w.live.getState().answer.status, "idle")

  await w.live.answerNow({ manual: true })
  assert.equal(screenshot.hidden, 1, "Answer that takes the screenshot answer off the screen")
  assert.equal(w.live.getState().answer.status, "done")

  // Without a screenshot answer, questions are answered automatically again, and that hides nothing.
  say(system, "And how do you monitor it?")
  await until(() => w.assistCalls("answer").length === 2 && w.live.getState().answer.status === "done", 2000, "automatic answer")
  assert.equal(screenshot.hidden, 1)
  screenshot.shown = true
  await w.live.deepAnswer(undefined, { manual: true })
  assert.equal(screenshot.hidden, 2, "a smart answer replaces it too")
  w.live.stop()
})

test("clearing the answers (Start over, a new screenshot answer) keeps listening and the transcript", async () => {
  setConfig({ liveAutoAnswer: false })
  const w = world()
  const { system } = await startLive(w)
  say(system, "Tell me about a conflict you had.")
  await until(() => w.live.getState().lines.some((l) => l.final), 2000, "transcript")
  await w.live.answerNow()
  await w.live.runAction("recap")
  assert.equal(w.live.getState().answer.status, "done")
  assert.equal(w.live.getState().panel.kind, "recap")
  w.live.clearAnswers()
  const s = w.live.getState()
  assert.equal(s.answer.status, "idle")
  assert.equal(s.answer.text, "")
  assert.equal(s.deep.status, "idle")
  assert.equal(s.panel.kind, null)
  assert.equal(s.active, true, "still listening")
  assert.ok(s.lines.some((l) => l.text === "Tell me about a conflict you had."), "transcript kept")
  w.live.stop()
})

test("auto answer: statements, the member's own words and auto-answer off don't trigger", async () => {
  setConfig()
  const w = world()
  const { system, mic } = await startLive(w)
  say(system, "Great, thanks for that.")
  say(mic, "What do you mean by scale?")
  say(mic, "Let's design a URL shortener then, do you have any questions for us?")
  // The interviewer keeps talking after a question: wait for them instead of answering the old one.
  say(system, "How do you test your code?")
  say(system, "Actually, let me give you some background first.")
  await sleep(60)
  assert.equal(w.live.getState().hints.clarify, false, "only the interviewer's words count")
  assert.equal(w.live.getState().panel.kind, null)
  setConfig({ liveAutoAnswer: false })
  say(system, "How do you test your code?")
  await sleep(60)
  assert.equal(w.assistCalls("answer").length, 0)
  w.live.stop()
})

test("'any questions for us?' brings smart questions to ask, not an answer", async () => {
  setConfig()
  const w = world()
  const pack = await w.prep.create({ name: "Acme", job: "Acme is hiring.", notes: "", files: [] })
  setConfig({ activePrepPack: pack.id })
  const { system } = await startLive(w)
  say(system, "We're almost out of time. Do you have any questions for us?")
  await until(() => w.live.getState().panel.status === "done", 2000, "follow-ups")
  assert.equal(w.assistCalls("answer").length, 0)
  const call = w.assistCalls("followups")[0].body
  assert.match(call.docs, /^Job description: Acme is hiring/, "follow-ups use the pack summary")
  const panel = w.live.getState().panel
  assert.equal(panel.kind, "followups")
  assert.equal(panel.auto, true)
  assert.equal(panel.result.groups[0].questions[0], "How is on-call organised?")
  w.live.stop()
})

test("open design prompt shows the clarify hint; running clarify clears it", async () => {
  setConfig({ liveAutoAnswer: false })
  const w = world()
  const { system } = await startLive(w)
  say(system, "Let's design a URL shortener.")
  await until(() => w.live.getState().hints.clarify, 1000, "hint")
  await w.live.runAction("clarify")
  const s = w.live.getState()
  assert.equal(s.hints.clarify, false)
  assert.deepEqual(s.panel.result.questions, [{ question: "What scale?", why: "Sets the design" }])
  w.live.closePanel()
  assert.equal(w.live.getState().panel.kind, null)
  w.live.stop()
})

test("actions: nothing transcribed or feature off gives a clear message, no server call", async () => {
  setConfig()
  const w = world({ features: { ...ALL_FEATURES, actions: false, deep: false } })
  await startLive(w)
  await w.live.runAction("recap")
  assert.match(w.live.getState().panel.error, /isn't available/)
  await w.live.deepAnswer()
  assert.match(w.live.getState().deep.error, /Smart mode isn't available/)
  const w2 = world()
  await startLive(w2)
  await w2.live.runAction("recap")
  assert.match(w2.live.getState().panel.error, /Nothing transcribed/)
  await w2.live.answerNow()
  assert.match(w2.live.getState().answer.error, /Nothing transcribed/)
  assert.equal(w.assistCalls().length + w2.assistCalls().length, 0)
  w.live.stop()
  w2.live.stop()
})

test("smart answer: stages, sources, text; cancel clears it", async () => {
  setConfig({ liveAutoAnswer: false })
  const w = world({ server: legionServer({ deepDelayMs: 25 }) })
  const { system } = await startLive(w)
  say(system, "How would you shard this table?")
  const done = w.live.deepAnswer()
  await until(() => w.live.getState().deep.stage === "searching the web", 2000, "stage")
  await done
  const d = w.live.getState().deep
  assert.equal(d.status, "done")
  assert.equal(d.text, "Deeper answer.")
  assert.deepEqual(d.sources, [{ title: "Docs", url: "https://example.com" }])
  assert.equal(d.stage, undefined)
  assert.equal(w.assistCalls("deep")[0].body.transcript.at(-1).text, "How would you shard this table?")

  const again = w.live.deepAnswer("what about hot keys?")
  await until(() => w.live.getState().deep.status === "thinking", 1000, "thinking")
  w.live.cancelDeep()
  await again
  assert.deepEqual(w.live.getState().deep, { text: "", status: "idle" })
  assert.equal(w.assistCalls("deep")[1].body.transcript.at(-1).text, "what about hot keys?", "typed extra counts as the question")
  w.live.stop()
})

test("chat: questions stream with history; slash commands run actions", async () => {
  setConfig({ liveAutoAnswer: false })
  const w = world()
  const { system } = await startLive(w)
  say(system, "Tell me about your biggest project.")
  await w.live.chatSend("What is CQRS?")
  await w.live.chatSend("and when not to use it?")
  const chats = w.assistCalls("chat")
  assert.equal(chats.length, 2)
  assert.equal(chats[0].body.question, "What is CQRS?")
  assert.equal(chats[0].body.messages, undefined)
  assert.deepEqual(chats[1].body.messages.map((m) => m.content), ["What is CQRS?", "Chat reply to: What is CQRS?"])
  const msgs = w.live.getState().chat.messages
  assert.equal(msgs.length, 4)
  assert.equal(msgs[3].status, "done")
  assert.ok(msgs[3].answerId)

  await w.live.chatSend("/recap")
  assert.equal(w.live.getState().panel.kind, "recap")
  await w.live.chatSend("/deep think about caching")
  assert.equal(w.assistCalls("deep").at(-1).body.transcript.at(-1).text, "think about caching")
  await w.live.chatSend("/simpler")
  assert.match(w.assistCalls("chat").at(-1).body.question, /simpler English/)
  assert.equal(w.live.getState().chat.messages.at(-2).display, "/simpler")
  w.live.chatClear()
  assert.deepEqual(w.live.getState().chat.messages, [])
  w.live.stop()
})

test("chat: a server error shows in the thread and isn't sent as history", async () => {
  setConfig({ liveAutoAnswer: false })
  const w = world({ server: legionServer({ fail: { chat: 429 } }) })
  await startLive(w)
  await w.live.chatSend("hello?")
  const last = w.live.getState().chat.messages.at(-1)
  assert.equal(last.status, "error")
  assert.match(last.content, /over today's limit/)
  assert.equal(w.live.getState().chat.busy, false)
  w.live.stop()
})

test("feedback and pinned modes reach the server", async () => {
  setConfig({ liveAutoAnswer: false })
  const w = world()
  const { system } = await startLive(w)
  say(system, "Why do you want to join us?")
  await w.live.answerNow()
  await w.live.feedback("answer", -1)
  const fb = w.server.calls.find((c) => c.path === "/v1/feedback").body
  assert.deepEqual(fb, { answer_id: w.live.getState().answer.answerId, rating: -1, action: "answer", playbook: "behavioral", version: "behavioral@3" })
  assert.equal(w.live.getState().answer.rating, -1)

  w.live.setMode("coding")
  assert.equal(configHelper.loadConfig().livePinnedMode, "coding")
  assert.deepEqual(w.live.getState().mode, { current: "coding", auto: false, confident: true, pinned: "coding" })
  await w.live.answerNow()
  const body = w.assistCalls("answer").at(-1).body
  assert.equal(body.playbook, "coding")
  assert.equal(body.previous_mode, undefined)
  w.live.setMode("auto")
  assert.equal(w.live.getState().mode.pinned, "auto")
  w.live.stop()
})

test("answer errors are shown, and a newer answer replaces an unfinished one", async () => {
  setConfig({ liveAutoAnswer: false })
  const w = world({ server: legionServer({ fail: { answer: 502 } }) })
  const { system } = await startLive(w)
  say(system, "What is your notice period?")
  await w.live.answerNow()
  assert.equal(w.live.getState().answer.status, "error")
  assert.match(w.live.getState().answer.error, /over today's limit/)

  const w2 = world({ server: legionServer({ delayMs: 20 }) })
  const s2 = await startLive(w2)
  say(s2.system, "First question here?")
  const first = w2.live.answerNow()
  await sleep(10)
  const second = w2.live.answerNow()
  await Promise.all([first, second])
  const a = w2.live.getState().answer
  assert.equal(a.status, "done")
  assert.equal(a.text, "Say: I led the Postgres migration.", "no mixed text from the aborted stream")
  w.live.stop()
  w2.live.stop()
})

test("stop: the interview is saved (late lines included) and a debrief is written", async () => {
  setConfig({ liveAutoAnswer: false })
  const w = world()
  const pack = await w.prep.create({ name: "Acme backend", job: "Acme is hiring.", notes: "", files: [] })
  setConfig({ liveAutoAnswer: false, activePrepPack: pack.id })
  const { system, mic } = await startLive(w)
  say(system, "Tell me about yourself?")
  say(mic, "I'm a backend engineer.")
  await w.live.answerNow()
  w.live.clear() // clearing the screen must not lose the saved interview
  say(system, "Why do you want to leave?")
  w.live.stop()
  say(mic, "I want to grow.") // arrives after stop, before the session is saved
  const saved = await until(() => w.sessions.list()[0]?.debriefStatus === "done" && w.sessions.list()[0], 3000, "debrief")
  const s = w.sessions.get(saved.id)
  assert.equal(s.title, "Acme backend")
  assert.equal(s.prepPackId, pack.id)
  assert.deepEqual(s.lines.map((l) => `${l.speaker}: ${l.text}`), [
    "interviewer: Tell me about yourself?",
    "me: I'm a backend engineer.",
    "interviewer: Why do you want to leave?",
    "me: I want to grow.",
  ])
  assert.equal(s.metrics.has_mic, true)
  assert.equal(s.metrics.questions_asked, 2)
  assert.deepEqual(s.shownAnswers, [{ question: "Tell me about yourself?", answer: "Say: I led the Postgres migration.", kind: "answer" }])
  assert.deepEqual(s.debrief, DEBRIEF)
  const req = w.assistCalls("debrief")[0].body
  assert.equal(req.transcript.length, 4)
  assert.equal(req.metrics.questions_asked, 2)
  assert.equal(req.shown_answers.length, 1)
  assert.match(req.docs, /Job description/)
  assert.deepEqual(w.live.getState().session, { id: s.id, debriefStatus: "done", error: undefined })
})

test("stop: 'don't save' keeps nothing; auto debrief off saves without a debrief; too short skips it", async () => {
  setConfig({ liveAutoAnswer: false, historyRetentionDays: -1 })
  const w = world()
  let socks = await startLive(w)
  say(socks.system, "A question for you?")
  say(socks.system, "Another question?")
  w.live.stop()
  await sleep(100)
  assert.deepEqual(w.sessions.list(), [])

  setConfig({ liveAutoAnswer: false, autoDebrief: false })
  const w2 = world()
  socks = await startLive(w2)
  say(socks.system, "A question for you?")
  say(socks.system, "Another question?")
  w2.live.stop()
  await until(() => w2.sessions.list().length === 1, 2000, "saved")
  await sleep(30)
  assert.equal(w2.sessions.list()[0].debriefStatus, "none")
  assert.equal(w2.assistCalls("debrief").length, 0)

  setConfig({ liveAutoAnswer: false })
  const w3 = world()
  socks = await startLive(w3)
  say(socks.system, "Just one question?")
  w3.live.stop()
  await until(() => w3.sessions.list().length === 1, 2000, "saved")
  await sleep(30)
  assert.equal(w3.assistCalls("debrief").length, 0, "one interviewer line is too short for a debrief")
})

test("debrief errors are kept on the session and can be retried", async () => {
  setConfig({ liveAutoAnswer: false })
  const failing = legionServer({ fail: { debrief: 429 } })
  const w = world({ server: failing })
  const { system } = await startLive(w)
  say(system, "Question one?")
  say(system, "Question two?")
  w.live.stop()
  const saved = await until(() => w.sessions.list()[0]?.debriefStatus === "error" && w.sessions.list()[0], 3000, "error")
  assert.match(w.sessions.get(saved.id).debriefError, /over today's limit/)
  assert.equal(w.live.getState().session.debriefStatus, "error")
  assert.deepEqual(await w.live.runDebrief("missing"), { ok: false, error: "That interview is no longer saved." })
})

test("share: the debrief is anonymised (names, emails, company) and the email is left out", async () => {
  setConfig({ liveAutoAnswer: false })
  const w = world()
  const pack = await w.prep.create({ name: "Acme", job: "Join Acme to build payments.", notes: "", files: [] })
  setConfig({ liveAutoAnswer: false, activePrepPack: pack.id })
  const { system } = await startLive(w)
  say(system, "Tell me about yourself?")
  say(system, "Why Acme?")
  w.live.stop()
  const saved = await until(() => w.sessions.list()[0]?.debriefStatus === "done" && w.sessions.list()[0], 3000, "debrief")
  assert.deepEqual(await w.live.shareSession(saved.id), { ok: true })
  const shared = w.server.calls.find((c) => c.path === "/v1/debrief/share").body.debrief
  const text = JSON.stringify(shared)
  assert.ok(!text.includes("anna@acme.io"))
  assert.ok(!text.includes("Anna"))
  assert.ok(!/Acme/i.test(text), text)
  assert.equal(shared.thank_you_email, undefined)
  assert.equal(shared.metrics.questions_asked, 2)
  assert.equal(w.sessions.get(saved.id).shared, true)
  assert.deepEqual(await w.live.shareSession("missing"), { ok: false, error: "There's no debrief to share yet." })
})

test("screen: policy 'never' and the screen feature being off both mean no image", async () => {
  setConfig({ liveAutoAnswer: false, liveScreen: "never" })
  const w = world()
  const { system } = await startLive(w)
  say(system, "Can you see my code?")
  await w.live.answerNow()
  assert.equal(w.assistCalls("answer")[0].body.screen, undefined)
  assert.equal(w.captures.n, 0)
  setConfig({ liveAutoAnswer: false })
  const w2 = world({ features: { ...ALL_FEATURES, screen: false } })
  const s2 = await startLive(w2)
  say(s2.system, "Can you see my code?")
  await w2.live.answerNow()
  assert.equal(w2.assistCalls("answer")[0].body.screen, undefined)
  assert.equal(w2.captures.n, 0)
  w.live.stop()
  w2.live.stop()
})

test("state updates are throttled for the renderer but always reflect the latest", async () => {
  setConfig({ liveAutoAnswer: false })
  const w = world()
  const { system } = await startLive(w)
  const before = w.states.length
  for (let i = 0; i < 30; i++) say(system, `Line number ${i} of a long monologue.`)
  await sleep(150)
  const sent = w.states.length - before
  assert.ok(sent >= 1 && sent <= 4, `sent ${sent} updates for 30 lines`)
  assert.equal(w.states.at(-1).lines.at(-1).text, "Line number 29 of a long monologue.")
  w.live.stop()
})

await run("live helper")
setTimeout(() => process.exit(process.exitCode || 0), 50) // transcriber sockets close 2.5 s after stop
