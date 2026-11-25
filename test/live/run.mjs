// Unit tests for live mode logic (no Electron needed).
//   npm run test:live
import assert from "node:assert/strict"
import { createRequire } from "node:module"
import vm from "node:vm"

const require = createRequire(import.meta.url)
const D = "../../test-dist"
const { TurnDetector, rms } = require(`${D}/electron/live/turnDetector.js`)
const { TranscriptStore, looksLikeQuestion } = require(`${D}/electron/live/transcriptStore.js`)
const { readSse, streamAnswer } = require(`${D}/electron/live/answerClient.js`)
const { RealtimeTranscriber } = require(`${D}/electron/live/realtimeTranscriber.js`)
const { GeminiTranscriber, mergeInterim, geminiTranscriptOf, otherApiVersion } = require(`${D}/electron/live/geminiTranscriber.js`)
const { LiveTranscriber } = require(`${D}/electron/live/transcriber.js`)
const { PCM_WORKLET_SOURCE, PCM_WORKLET_NAME } = require(`${D}/src/lib/live/pcmWorklet.js`)

const tests = []
const test = (name, fn) => tests.push({ name, fn })

// ---------- helpers ----------
const RATE = 24000
function tone(ms, amp = 0.3, freq = 220, rate = RATE) {
  const n = Math.round((rate * ms) / 1000)
  const out = new Int16Array(n)
  for (let i = 0; i < n; i++) out[i] = Math.round(Math.sin((2 * Math.PI * freq * i) / rate) * amp * 32767)
  return out
}
function noise(ms, amp = 0.001) {
  const n = Math.round((RATE * ms) / 1000)
  const out = new Int16Array(n)
  for (let i = 0; i < n; i++) out[i] = Math.round((Math.random() * 2 - 1) * amp * 32767)
  return out
}
const chunks = (pcm, size = 2400) => {
  const out = []
  for (let i = 0; i < pcm.length; i += size) out.push(pcm.slice(i, i + size))
  return out
}

// ---------- AudioWorklet resampler ----------
function runWorklet(inputRate, seconds, freq, channels = 2) {
  const posted = []
  const sandbox = {
    sampleRate: inputRate,
    Math, Float32Array, Int16Array,
    AudioWorkletProcessor: class { constructor() { this.port = { postMessage: (m) => posted.push(m) } } },
    registerProcessor: (name, cls) => { sandbox.registered = { name, cls } },
  }
  vm.runInNewContext(PCM_WORKLET_SOURCE, sandbox)
  const proc = new sandbox.registered.cls()
  const total = Math.round(inputRate * seconds)
  for (let start = 0; start < total; start += 128) {
    const frames = Math.min(128, total - start)
    const block = []
    for (let c = 0; c < channels; c++) {
      const ch = new Float32Array(frames)
      for (let i = 0; i < frames; i++) ch[i] = 0.5 * Math.sin((2 * Math.PI * freq * (start + i)) / inputRate)
      block.push(ch)
    }
    proc.process([block])
  }
  return { name: sandbox.registered.name, posted }
}

test("worklet: 48 kHz stereo -> 24 kHz mono PCM16 in 100 ms chunks, pitch and level kept", () => {
  const { name, posted } = runWorklet(48000, 1, 440)
  assert.equal(name, PCM_WORKLET_NAME)
  assert.equal(posted.length, 10)
  const pcm = new Int16Array(posted.flatMap((p) => [...new Int16Array(p.pcm)]))
  assert.equal(pcm.length, 24000)
  let crossings = 0
  for (let i = 1; i < pcm.length; i++) if ((pcm[i - 1] < 0) !== (pcm[i] < 0)) crossings++
  assert.ok(Math.abs(crossings - 880) <= 4, `zero crossings ${crossings}`)
  const level = posted.at(-1).level
  assert.ok(Math.abs(level - 0.5 / Math.SQRT2) < 0.03, `level ${level}`)
})

test("worklet: 44.1 kHz input also comes out at 24 kHz", () => {
  const { posted } = runWorklet(44100, 2, 300, 1)
  const samples = posted.length * 2400
  assert.ok(Math.abs(samples - 48000) <= 2400, `samples ${samples}`)
})

// ---------- turn detection ----------
test("turn detector: silence -> speech (with preroll) -> pause -> commit", () => {
  const d = new TurnDetector()
  const events = []
  for (const c of chunks(noise(1000))) events.push(d.feed(c).type)
  assert.ok(events.every((e) => e === "silence"))
  const speech = chunks(tone(2000))
  const first = d.feed(speech[0])
  const second = d.feed(speech[1])
  assert.equal(first.type, "silence") // 100 ms isn't enough to count as speech
  assert.equal(second.type, "speech-start")
  assert.ok(second.preroll.length >= 3, "keeps ~400 ms before speech")
  for (const c of speech.slice(2)) assert.equal(d.feed(c).type, "speech")
  const after = chunks(noise(1000)).map((c) => d.feed(c).type)
  assert.equal(after.filter((t) => t === "speech-end").length, 1)
  assert.equal(after.indexOf("speech-end"), 7) // 750 ms of silence ends the turn
  assert.equal(d.isSpeaking, false)
})

test("turn detector: long monologue is split every 20 s but keeps listening", () => {
  const d = new TurnDetector()
  const types = chunks(tone(45000)).map((c) => d.feed(c).type)
  assert.equal(types.filter((t) => t === "speech-end").length, 2)
  assert.equal(d.isSpeaking, true)
})

test("turn detector: adapts to steady background noise", () => {
  const d = new TurnDetector()
  for (const c of chunks(noise(3000, 0.01))) d.feed(c) // hum around the threshold
  const types = chunks(noise(2000, 0.01)).map((c) => d.feed(c).type)
  assert.ok(types.every((t) => t === "silence"))
  assert.ok(rms(tone(100)) > 0.2)
})

// ---------- transcript ----------
test("transcript store: orders by commit, merges deltas, drops empty turns", () => {
  const s = new TranscriptStore()
  const finals = []
  s.on("final", (l) => finals.push(l.text))
  s.committed("system", "item_1")
  s.committed("mic", "item_1") // same id from another session is a different line
  s.delta("system", "item_1", "How would ")
  s.delta("mic", "item_1", "Sure")
  s.delta("system", "item_1", "you scale it?")
  s.committed("system", "item_2")
  s.completed("system", "item_2", "") // silence -> removed
  s.completed("mic", "item_1", "Sure.")
  s.completed("system", "item_1", "How would you scale it?")
  const snap = s.snapshot()
  assert.deepEqual(snap.map((l) => [l.speaker, l.text]), [["interviewer", "How would you scale it?"], ["me", "Sure."]])
  assert.deepEqual(finals, ["Sure.", "How would you scale it?"])
  assert.deepEqual(s.forAnswer()[0], { speaker: "interviewer", text: "How would you scale it?" })
  assert.equal(s.isLatestFromInterviewer("system:item_1"), true)
  s.delta("system", "item_3", "And also")
  assert.equal(s.isLatestFromInterviewer("system:item_1"), false)
})

test("question detection", () => {
  for (const q of [
    "How would you design a rate limiter?",
    "Tell me about a time you disagreed with your manager.",
    "Okay, great. Can you walk me through your last project",
    "so what's the time complexity of that",
    "Design a URL shortener for us.",
  ]) assert.equal(looksLikeQuestion(q), true, q)
  for (const s of ["Okay.", "Great, thanks.", "Yeah that makes sense to me.", "I worked at a bank for three years."]) {
    assert.equal(looksLikeQuestion(s), false, s)
  }
})

// ---------- answer stream ----------
function sseResponse(text, status = 200) {
  const bytes = new TextEncoder().encode(text)
  let i = 0
  return new Response(new ReadableStream({
    pull(c) { if (i >= bytes.length) return c.close(); c.enqueue(bytes.slice(i, i + 5)); i += 5 },
  }), { status, headers: { "content-type": "text/event-stream" } })
}

test("answer client: reads streamed deltas split across chunks", async () => {
  const got = []
  await streamAnswer(
    { transcript: [{ speaker: "interviewer", text: "Why us?" }] },
    {
      apiUrl: "https://srv", token: "t",
      fetchImpl: async (url, init) => {
        assert.equal(url, "https://srv/v1/live/answer")
        assert.equal(init.headers.authorization, "Bearer t")
        return sseResponse('data: {"delta":"Because "}\n\ndata: {"delta":"you ship."}\r\n\r\ndata: {"done":true}\n\n')
      },
    },
    (d) => got.push(d),
  )
  assert.equal(got.join(""), "Because you ship.")
})

test("answer client: server errors become readable messages and reach AuthHelper", async () => {
  let inspected = null
  await assert.rejects(
    streamAnswer({ transcript: [] }, {
      apiUrl: "https://srv", token: "t",
      inspect: (status, body) => (inspected = { status, body }),
      fetchImpl: async () => new Response(JSON.stringify({ error: { message: "You've used today's 150 requests." }, legion_code: "quota_exceeded" }), { status: 429 }),
    }, () => {}),
    /today's 150 requests/,
  )
  assert.equal(inspected.status, 429)
  await assert.rejects(
    streamAnswer({ transcript: [] }, { apiUrl: "x", token: "t", fetchImpl: async () => sseResponse('data: {"error":"broke off"}\n\n') }, () => {}),
    /broke off/,
  )
})

test("readSse handles a final event without trailing blank line", async () => {
  const out = []
  for await (const d of readSse(sseResponse("data: a\n\ndata: b").body)) out.push(d)
  assert.deepEqual(out, ["a", "b"])
})

// ---------- realtime transcriber (fake socket) ----------
class FakeSocket {
  constructor(url, headers) { this.url = url; this.headers = headers; this.readyState = 0; this.sent = []; this.handlers = {} }
  on(ev, cb) { this.handlers[ev] = cb }
  send(m) { this.sent.push(JSON.parse(m)) }
  close() { this.readyState = 3; this.handlers.close?.(1000, "") }
  open() { this.readyState = 1; this.handlers.open?.() }
  server(msg) { this.handlers.message?.(Buffer.from(JSON.stringify(msg))) }
  drop() { this.readyState = 3; this.handlers.close?.(1006, "") }
}

test("transcriber: sends only speech + commits, maps transcription events, reconnects", async () => {
  const store = new TranscriptStore()
  const sockets = []
  let sessions = 0
  const t = new RealtimeTranscriber({
    source: "system",
    store,
    getSession: async () => ({ client_secret: `ek_${++sessions}`, url: "wss://x/realtime", model: "m", session: { type: "transcription" } }),
    createSocket: (url, headers) => { const s = new FakeSocket(url, headers); sockets.push(s); return s },
    retryDelayMs: () => 5,
  })
  await t.start()
  assert.equal(sockets[0].headers.authorization, "Bearer ek_1")
  // audio before the socket opens is queued
  for (const c of chunks(noise(500))) t.pushAudio(c)
  for (const c of chunks(tone(1000))) t.pushAudio(c)
  sockets[0].open()
  assert.equal(t.status, "live")
  assert.equal(sockets[0].sent[0].type, "session.update")
  for (const c of chunks(noise(1000))) t.pushAudio(c)
  const types = sockets[0].sent.map((m) => m.type)
  const appends = types.filter((x) => x === "input_audio_buffer.append").length
  assert.ok(appends >= 14 && appends <= 22, `appends ${appends}`) // speech + preroll + trailing pause, not the silence before
  assert.equal(types.filter((x) => x === "input_audio_buffer.commit").length, 1)
  assert.equal(types.at(-1), "input_audio_buffer.commit")

  sockets[0].server({ type: "input_audio_buffer.committed", item_id: "it1" })
  sockets[0].server({ type: "conversation.item.input_audio_transcription.delta", item_id: "it1", delta: "Hello " })
  sockets[0].server({ type: "conversation.item.input_audio_transcription.completed", item_id: "it1", transcript: "Hello there." })
  assert.deepEqual(store.snapshot().map((l) => l.text), ["Hello there."])

  sockets[0].drop()
  assert.equal(t.status, "reconnecting")
  await new Promise((r) => setTimeout(r, 30))
  assert.equal(sockets.length, 2)
  assert.equal(sockets[1].headers.authorization, "Bearer ek_2")
  sockets[1].open()
  assert.equal(t.status, "live")
  t.stop()
  assert.equal(t.status, "stopped")
})

test("transcriber: server refusal (e.g. daily limit) is fatal, no retry loop", async () => {
  let fatal = null
  let calls = 0
  const t = new RealtimeTranscriber({
    source: "mic",
    store: new TranscriptStore(),
    getSession: async () => { calls++; throw new Error("You've started live transcription 40 times today.") },
    createSocket: () => { throw new Error("should not connect") },
  })
  t.on("fatal", (m) => (fatal = m))
  await t.start()
  assert.equal(t.status, "error")
  assert.match(fatal, /40 times/)
  await new Promise((r) => setTimeout(r, 20))
  assert.equal(calls, 1)
})

// ---------- Gemini Live transcriber ----------
const GEMINI = (n, extra = {}) => ({
  provider: "gemini",
  token: `auth_tokens/t${n}`,
  url: "wss://gemini/ws",
  model: "gemini-3.5-transcribe-live",
  setup: { model: "models/gemini-3.5-transcribe-live", generationConfig: { responseModalities: ["TEXT"] }, inputAudioTranscription: { languageCodes: ["en"] } },
  expires_at: Math.floor(Date.now() / 1000) + 3600,
  uses: 3,
  sample_rate: 24000,
  ...extra,
})

test("gemini: token in the URL, setup first, audio waits for setupComplete, only speech, pause ends the stream", async () => {
  const store = new TranscriptStore()
  const sockets = []
  let clock = Date.now()
  const t = new GeminiTranscriber({
    source: "system",
    store,
    now: () => clock,
    first: GEMINI(1),
    getSession: async () => { throw new Error("should reuse the first token") },
    createSocket: (url, headers) => { const s = new FakeSocket(url, headers); sockets.push(s); return s },
    retryDelayMs: () => 5,
  })
  await t.start()
  assert.equal(sockets[0].url, "wss://gemini/ws?access_token=auth_tokens%2Ft1")
  for (const c of chunks(noise(500))) t.pushAudio(c)
  for (const c of chunks(tone(1000))) t.pushAudio(c)
  sockets[0].open()
  assert.deepEqual(Object.keys(sockets[0].sent[0]), ["setup"], "setup is the first message")
  assert.equal(sockets[0].sent.length, 1, "audio waits until Gemini says the setup is done")
  assert.notEqual(t.status, "live")
  sockets[0].server({ setupComplete: {} })
  assert.equal(t.status, "live")
  for (const c of chunks(noise(1000))) t.pushAudio(c)
  const audio = sockets[0].sent.filter((m) => m.realtimeInput?.audio)
  assert.ok(audio.length >= 14 && audio.length <= 22, `audio chunks ${audio.length}`)
  assert.equal(audio[0].realtimeInput.audio.mimeType, "audio/pcm;rate=24000")
  assert.deepEqual(sockets[0].sent.at(-1), { realtimeInput: { audioStreamEnd: true } }, "a pause finalizes the words")

  // Interim words replace each other, then the final text.
  sockets[0].server({ serverContent: { interimInputTranscription: { text: "Tell me" } } })
  assert.deepEqual(store.snapshot().map((l) => [l.text, l.final]), [["Tell me", false]])
  sockets[0].server({ serverContent: { interimInputTranscription: { text: "Tell me about your" } } })
  assert.deepEqual(store.snapshot().map((l) => [l.text, l.final]), [["Tell me about your", false]])
  sockets[0].server({ serverContent: { inputTranscription: { text: "Tell me about your last project." } } })
  const lines = store.all()
  assert.deepEqual(lines.map((l) => [l.text, l.final]), [["Tell me about your last project.", true]])
  assert.ok(lines[0].startMs > 0 && lines[0].endMs >= lines[0].startMs, "timings for the debrief")

  // The 10-minute limit ends the connection: the half-said sentence is kept, and the same token reconnects.
  sockets[0].server({ serverContent: { interimInputTranscription: { text: "And how did" } } })
  clock += 10 * 60 * 1000
  sockets[0].handlers.close?.(1000, "")
  assert.deepEqual(store.snapshot().map((l) => l.text).at(-1), "And how did")
  assert.equal(store.snapshot().at(-1).final, true)
  await new Promise((r) => setTimeout(r, 20))
  assert.equal(sockets.length, 2)
  assert.equal(sockets[1].url, "wss://gemini/ws?access_token=auth_tokens%2Ft1")
  sockets[1].open()
  sockets[1].server({ setupComplete: {} })
  assert.equal(t.status, "live")
  t.stop()
  assert.equal(t.status, "stopped")
})

test("gemini: a token that's refused at once or used up is replaced by a new one from the server", async () => {
  const sockets = []
  let sessions = 1
  const t = new GeminiTranscriber({
    source: "mic",
    store: new TranscriptStore(),
    first: GEMINI(1, { uses: 1 }),
    getSession: async () => GEMINI(++sessions),
    createSocket: (url, headers) => { const s = new FakeSocket(url, headers); sockets.push(s); return s },
    retryDelayMs: () => 5,
  })
  await t.start()
  sockets[0].open()
  sockets[0].drop() // closed right away
  await new Promise((r) => setTimeout(r, 30))
  assert.equal(sockets[1].url, "wss://gemini/ws?access_token=auth_tokens%2Ft2")
  sockets[1].open()
  sockets[1].server({ setupComplete: {} })
  assert.equal(t.status, "live")
  t.stop()
})

test("gemini: a connection refused before it opens is tried on the other API version (v1beta <-> v1alpha)", async () => {
  const sockets = []
  let sessions = 1
  const URL = "wss://g/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContentConstrained"
  const t = new GeminiTranscriber({
    source: "system",
    store: new TranscriptStore(),
    first: GEMINI(1, { url: URL }),
    getSession: async () => GEMINI(++sessions, { url: URL }),
    createSocket: (url, headers) => { const s = new FakeSocket(url, headers); sockets.push(s); return s },
    retryDelayMs: () => 5,
  })
  await t.start()
  sockets[0].drop() // a 404 at the handshake: never opened
  await new Promise((r) => setTimeout(r, 30))
  assert.match(sockets[1].url, /\.v1alpha\.GenerativeService/)
  sockets[1].open()
  sockets[1].server({ setupComplete: {} })
  assert.equal(t.status, "live")
  t.stop()
  assert.equal(otherApiVersion("https://x/v1alpha/auth_tokens"), "https://x/v1beta/auth_tokens")
})

test("gemini: interim text replaces, increments append; message parsing", () => {
  assert.equal(mergeInterim("", "Hello"), "Hello")
  assert.equal(mergeInterim("Hello", "Hello there"), "Hello there")
  assert.equal(mergeInterim("Hello there how", "Hello there"), "Hello there", "a corrected guess replaces")
  assert.equal(mergeInterim("Tell me about your migration", "and"), "Tell me about your migration and")
  assert.deepEqual(geminiTranscriptOf({ serverContent: { inputTranscription: { text: "Hi." } } }), { interim: undefined, final: "Hi." })
  assert.deepEqual(geminiTranscriptOf({ server_content: {} }), {})
})

test("live transcriber: uses the service the server set up, without asking twice", async () => {
  const make = (info) => {
    let calls = 0
    const sockets = []
    const t = new LiveTranscriber({
      source: "system",
      store: new TranscriptStore(),
      getSession: async () => (calls++, info),
      createSocket: (url, headers) => { const s = new FakeSocket(url, headers); sockets.push(s); return s },
      retryDelayMs: () => 5,
    })
    return { t, sockets, calls: () => calls }
  }
  const g = make(GEMINI(1))
  await g.t.start()
  assert.equal(g.t.provider, "gemini")
  assert.equal(g.calls(), 1)
  assert.match(g.sockets[0].url, /access_token=/)
  g.sockets[0].open()
  g.sockets[0].server({ setupComplete: {} })
  assert.equal(g.t.status, "live")
  g.t.stop()

  const o = make({ client_secret: "ek_1", url: "wss://openai/realtime", model: "gpt-live-transcribe" })
  await o.t.start()
  assert.equal(o.t.provider, "openai")
  assert.equal(o.calls(), 1, "the first session isn't fetched twice")
  assert.equal(o.sockets[0].headers.authorization, "Bearer ek_1")
  o.sockets[0].open()
  assert.equal(o.t.status, "live")
  o.t.stop()

  let fatal = null
  const bad = new LiveTranscriber({ source: "mic", store: new TranscriptStore(), getSession: async () => { throw new Error("Live transcription isn't set up") }, createSocket: () => null })
  bad.on("fatal", (m) => (fatal = m))
  await bad.start()
  assert.equal(bad.status, "error")
  assert.match(fatal, /isn't set up/)
})

// ---------- run ----------
let failed = 0
for (const t of tests) {
  try { await t.fn(); console.log("  ✓", t.name) }
  catch (e) { failed++; console.log("  ✗", t.name, "\n    ", e.message) }
}
console.log(`\n${tests.length - failed}/${tests.length} passed`)
process.exit(failed ? 1 : 0)
