// Chat commands, spoken triggers, what the model sees, and screen-context decisions.
import { assert, load, run, test } from "../helpers.mjs"

const { parseCommand, ChatThread, COMMANDS } = load("electron/live/chat")
const { isQuestionsForUs, isOpenDesignPrompt, refersToScreen } = load("electron/live/triggers")
const { buildAssistBody, searchQuery, BUDGET } = load("electron/live/context")
const { dHash, hamming, shouldAttach, regionToRect, fitWithin, validRegion, ScreenContext, CHANGE_THRESHOLD } = load(
  "electron/live/screenContext"
)

// ---------------------------------------------------------------- chat

test("chat: plain text is a question; blank input is ignored", () => {
  assert.deepEqual(parseCommand("  what is CAP?  "), { kind: "chat", question: "what is CAP?", display: "what is CAP?" })
  assert.deepEqual(parseCommand("   "), { kind: "empty" })
})

test("chat: slash commands map to actions (with aliases)", () => {
  assert.deepEqual(parseCommand("/recap"), { kind: "action", action: "recap" })
  for (const c of ["/follow", "/followup", "/followups", "/ask", "/FOLLOW"]) {
    assert.deepEqual(parseCommand(c), { kind: "action", action: "followups" }, c)
  }
  assert.deepEqual(parseCommand("/clarify"), { kind: "action", action: "clarify" })
  assert.deepEqual(parseCommand("/deep"), { kind: "action", action: "deep", extra: undefined })
  assert.deepEqual(parseCommand("/think how would sharding work here"), { kind: "action", action: "deep", extra: "how would sharding work here" })
})

test("chat: rewrite commands carry the last answer; unknown commands are just text", () => {
  const simpler = parseCommand("/simpler", "We used Kafka for event sourcing.")
  assert.equal(simpler.kind, "chat")
  assert.equal(simpler.display, "/simpler")
  assert.match(simpler.question, /simpler English/)
  assert.match(simpler.question, /Kafka for event sourcing/)
  const shorter = parseCommand("/shorter", "x".repeat(3000))
  assert.ok(shorter.question.length < 1700, "last answer is trimmed")
  assert.match(parseCommand("/example", "A").question, /without inventing/)
  assert.match(parseCommand("/explain idempotency").question, /"idempotency"/)
  assert.match(parseCommand("/explain").question, /last technical term/)
  assert.match(parseCommand("/star led the migration to Postgres, cut costs 30%").question, /using only these facts: led the migration/)
  assert.deepEqual(parseCommand("/frobnicate x"), { kind: "chat", question: "/frobnicate x", display: "/frobnicate x" })
  assert.ok(COMMANDS.every((c) => c.name.startsWith("/") && c.help))
})

test("chat thread: history keeps finished messages only, last N exchanges", () => {
  const t = new ChatThread(2)
  for (let i = 0; i < 4; i++) {
    t.add({ role: "user", content: `q${i}`, status: "done" })
    t.add({ role: "assistant", content: `a${i}`, status: "done" })
  }
  t.add({ role: "user", content: "broken", status: "error" })
  t.add({ role: "assistant", content: "half", status: "streaming" })
  t.add({ role: "assistant", content: "   ", status: "done" })
  assert.deepEqual(t.history().map((m) => m.content), ["q2", "a2", "q3", "a3"])
  t.clear()
  assert.deepEqual(t.history(), [])
})

// ---------------------------------------------------------------- triggers

test("triggers: 'questions for us' in four languages, not 'questions about the task'", () => {
  const yes = [
    "So, do you have any questions for us?",
    "Do you have any questions?",
    "We have about five minutes left. Any questions for me?",
    "Is there anything you'd like to ask?",
    "What would you like to know about the team?",
    "OK, the floor is yours.",
    "Any questions from your side?",
    "Есть ли у вас какие-нибудь вопросы?",
    "Хорошо, какие у вас вопросы к нам?",
    "Haben Sie noch Fragen?",
    "¿Tienes alguna pregunta?",
  ]
  const no = [
    "Do you have any questions about the task?",
    "Any questions on the requirements before you start?",
    "What questions would you ask a customer?",
    "Tell me about a time you had questions about a decision.",
    "Let's move on to the next question.",
  ]
  for (const t of yes) assert.ok(isQuestionsForUs(t), `should trigger: ${t}`)
  for (const t of no) assert.ok(!isQuestionsForUs(t), `should not trigger: ${t}`)
})

test("triggers: open design prompts vs ordinary questions", () => {
  for (const t of [
    "Let's design a URL shortener.",
    "How would you design Twitter's timeline?",
    "Can you design a rate limiter for our API?",
    "This is a system design round.",
    "Walk me through the architecture you'd use.",
    "Спроектируйте, пожалуйста, чат.",
    "Как бы вы масштабировали эту систему?",
  ])
    assert.ok(isOpenDesignPrompt(t), t)
  for (const t of ["Tell me about yourself.", "Why do you want this job?", "What's the time complexity?", "Who designed the old system?"])
    assert.ok(!isOpenDesignPrompt(t), t)
})

test("triggers: references to the screen", () => {
  for (const t of [
    "As you can see, the query is slow.",
    "I'm sharing my screen now.",
    "Can you see my code?",
    "What does this function return?",
    "Look at line 14.",
    "On the left there's the load balancer.",
    "Посмотрите на эту функцию.",
    "Видите мой экран?",
  ])
    assert.ok(refersToScreen(t), t)
  for (const t of ["Tell me about your last project.", "How do you handle conflict?"]) assert.ok(!refersToScreen(t), t)
})

// ---------------------------------------------------------------- context

const settings = { liveProfile: "", liveNativeLanguage: "", livePlainEnglish: false, livePinnedMode: "auto" }
const lines = (n) => Array.from({ length: n }, (_, i) => ({ speaker: i % 2 ? "me" : "interviewer", text: `line ${i}` }))

test("context: answer body has transcript, auto playbook and nothing empty", () => {
  const body = buildAssistBody({ action: "answer", lines: lines(4), settings })
  assert.deepEqual(Object.keys(body).sort(), ["action", "playbook", "transcript"])
  assert.equal(body.playbook, "auto")
  assert.equal(body.transcript.length, 4)
})

test("context: settings, docs, screen and previous mode are passed for live answers", () => {
  const body = buildAssistBody({
    action: "deep",
    lines: lines(2),
    settings: { liveProfile: " 5 years Go ", liveNativeLanguage: "Russian", livePlainEnglish: true, livePinnedMode: "coding" },
    previousMode: "behavioral",
    problemContext: "Two sum",
    docs: "Resume: Go",
    screen: { data: "AAAA", media_type: "image/jpeg" },
  })
  assert.equal(body.profile, "5 years Go")
  assert.equal(body.native_language, "Russian")
  assert.equal(body.plain_english, true)
  assert.equal(body.playbook, "coding")
  assert.equal(body.previous_mode, "behavioral")
  assert.equal(body.context, "Two sum")
  assert.equal(body.docs, "Resume: Go")
  assert.deepEqual(body.screen, { data: "AAAA", media_type: "image/jpeg" })
})

test("context: JSON actions get no live-only fields; chat gets question and last 12 messages", () => {
  const recap = buildAssistBody({
    action: "recap",
    lines: lines(3),
    settings: { ...settings, liveNativeLanguage: "Russian", livePlainEnglish: true },
    screen: { data: "AAAA", media_type: "image/jpeg" },
  })
  for (const k of ["native_language", "plain_english", "playbook", "screen", "question"]) assert.ok(!(k in recap), k)
  const messages = Array.from({ length: 20 }, (_, i) => ({ role: i % 2 ? "assistant" : "user", content: `m${i}` }))
  const chat = buildAssistBody({ action: "chat", lines: lines(1), settings, question: "and the second?", messages })
  assert.equal(chat.question, "and the second?")
  assert.equal(chat.messages.length, 12)
  assert.equal(chat.messages[0].content, "m8")
})

test("context: budgets cap transcript, profile, docs and context", () => {
  const big = buildAssistBody({
    action: "answer",
    lines: lines(500),
    settings: { ...settings, liveProfile: "p".repeat(10000) },
    docs: "d".repeat(10000),
    problemContext: "c".repeat(10000),
  })
  assert.equal(big.transcript.length, BUDGET.lines)
  assert.equal(big.transcript.at(-1).text, "line 499")
  assert.equal(big.profile.length, BUDGET.profile)
  assert.equal(big.docs.length, BUDGET.docs)
  assert.equal(big.context.length, BUDGET.context)
  const debrief = buildAssistBody({ action: "debrief", lines: lines(2000), settings })
  assert.equal(debrief.transcript.length, BUDGET.debriefLines)
})

test("context: prep search query uses the last interviewer lines and the typed question", () => {
  const q = searchQuery(
    [
      { speaker: "interviewer", text: "Tell me about Kafka." },
      { speaker: "me", text: "Sure." },
      { speaker: "interviewer", text: "And leadership?" },
      { speaker: "interviewer", text: "Any conflict stories?" },
    ],
    "my mentoring"
  )
  assert.equal(q, "And leadership? Any conflict stories? my mentoring")
  assert.equal(searchQuery([], undefined), "")
})

// ---------------------------------------------------------------- screen

function bitmap(w, h, f) {
  const data = new Uint8Array(w * h * 4)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const v = f(x, y)
      data.set([v, v, v, 255], (y * w + x) * 4)
    }
  return data
}

test("screen: dHash is stable, sensitive to real changes, 64 bits as 16 hex chars", () => {
  const a = dHash(bitmap(9, 8, (x) => x * 20), 9, 8)
  const b = dHash(bitmap(9, 8, (x) => x * 20 + 1), 9, 8)
  const c = dHash(bitmap(9, 8, (x) => 200 - x * 20), 9, 8)
  assert.equal(a.length, 16)
  assert.equal(hamming(a, b), 0, "brightness shift doesn't count as a change")
  assert.equal(hamming(a, c), 64, "mirrored image flips every bit")
  assert.equal(hamming("ff", "ffff"), 16, "different lengths count as fully different")
})

test("screen: attach policy", () => {
  assert.equal(shouldAttach({ policy: "never", distance: null, screenCue: true }), false)
  assert.equal(shouldAttach({ policy: "always", distance: 0, screenCue: false }), true)
  assert.equal(shouldAttach({ policy: "smart", distance: null, screenCue: false }), true, "first shot goes")
  assert.equal(shouldAttach({ policy: "smart", distance: 0, screenCue: true }), true, "asked about the screen")
  assert.equal(shouldAttach({ policy: "smart", distance: CHANGE_THRESHOLD - 1, screenCue: false }), false)
  assert.equal(shouldAttach({ policy: "smart", distance: CHANGE_THRESHOLD, screenCue: false }), true)
})

test("screen: region maths and validation", () => {
  assert.deepEqual(regionToRect({ x: 0.25, y: 0.5, width: 0.5, height: 0.25 }, 1000, 800), { x: 250, y: 400, width: 500, height: 200 })
  assert.deepEqual(regionToRect({ x: 0.9, y: 0.9, width: 0.5, height: 0.5 }, 100, 100), { x: 90, y: 90, width: 10, height: 10 }, "clamped")
  assert.deepEqual(fitWithin(2560, 1440), { width: 1280, height: 720 })
  assert.deepEqual(fitWithin(800, 600), { width: 800, height: 600 })
  assert.deepEqual(fitWithin(1000, 4000), { width: 320, height: 1280 })
  assert.ok(validRegion({ x: 0, y: 0, width: 1, height: 1 }))
  assert.ok(!validRegion({ x: 0.5, y: 0, width: 0.6, height: 1 }), "past the right edge")
  assert.ok(!validRegion({ x: 0, y: 0, width: 0.01, height: 1 }), "too thin")
  assert.ok(!validRegion({ x: "0", y: 0, width: 1, height: 1 }))
  assert.ok(!validRegion(null))
})

test("screen context: sends the first shot, skips unchanged screens, sends when asked or changed", async () => {
  let pixels = bitmap(9, 8, (x) => x * 20)
  let calls = 0
  const ctx = new ScreenContext(async () => {
    calls++
    return { jpeg: Buffer.from("jpeg-bytes"), hashPixels: { data: pixels, width: 9, height: 8 } }
  })
  const first = await ctx.maybeAttach("smart", false)
  assert.deepEqual(first, { data: Buffer.from("jpeg-bytes").toString("base64"), media_type: "image/jpeg" })
  assert.equal(await ctx.maybeAttach("smart", false), null, "same screen")
  assert.ok(await ctx.maybeAttach("smart", true), "conversation points at the screen")
  pixels = bitmap(9, 8, (x, y) => ((x + y) % 2) * 200)
  assert.ok(await ctx.maybeAttach("smart", false), "screen changed")
  assert.equal(await ctx.maybeAttach("never", true), null)
  assert.equal(calls, 4, "'never' doesn't even capture")
  ctx.reset()
  assert.ok(await ctx.maybeAttach("smart", false), "after reset the next shot goes again")
})

test("screen context: a failing or empty capture means no image, never an error", async () => {
  const quiet = console.warn
  console.warn = () => {}
  try {
    assert.equal(await new ScreenContext(async () => { throw new Error("denied") }).maybeAttach("always", true), null)
    assert.equal(await new ScreenContext(async () => null).maybeAttach("always", true), null)
  } finally {
    console.warn = quiet
  }
})

await run("live logic")
