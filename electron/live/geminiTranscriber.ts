// One live transcription stream (interviewer audio or your mic) to Google's Gemini Live API
// (gemini-3.5-transcribe-live). Same job and same events as RealtimeTranscriber (OpenAI):
//
// - The Legion server hands out a short-lived Gemini token; audio goes straight from this app to Google.
// - Only speech is sent: the app's own pause detection starts and ends each turn, and at each pause it tells
//   Gemini the stream ended, which finalizes the words right away.
// - Gemini sends interim words while someone is talking and the finished text when they pause.
// - A Gemini connection lasts at most 10 minutes: when it closes, the app reconnects (reusing the token while it
//   has uses left) and the audio of those moments waits in a queue, so nothing is lost.

import { EventEmitter } from "events"
import { TurnDetector } from "./turnDetector"
import { LiveSource, TranscriptStore } from "./transcriptStore"
import type { TranscriberStatus, WSFactory, WSLike } from "./realtimeTranscriber"

export interface GeminiSessionInfo {
  provider: "gemini"
  /** Ephemeral token ("auth_tokens/..."). */
  token: string
  /** WebSocket endpoint without the token. */
  url: string
  model: string
  /** The setup message's content: model, generationConfig, inputAudioTranscription. */
  setup: Record<string, unknown>
  /** Unix seconds. */
  expires_at: number
  /** How many connections the token allows. */
  uses?: number
  sample_rate?: number
}

const OPEN = 1
const MAX_QUEUE_CHUNKS = 80 // ~8 s of audio buffered while (re)connecting

export interface GeminiTranscriberOptions {
  source: LiveSource
  store: TranscriptStore
  getSession: (source: LiveSource) => Promise<GeminiSessionInfo>
  createSocket: WSFactory
  retryDelayMs?: (attempt: number) => number
  maxRetries?: number
  now?: () => number
  /** The session from the first server request (already fetched to find out the provider). */
  first?: GeminiSessionInfo
}

/** v1beta <-> v1alpha in a Gemini API URL. */
export function otherApiVersion(url: string): string {
  return url.includes("v1beta") ? url.replace(/v1beta/g, "v1alpha") : url.replace(/v1alpha/g, "v1beta")
}

/** Pulls the transcription text out of a Gemini Live server message. */
export function geminiTranscriptOf(msg: any): { interim?: string; final?: string } {
  const c = msg?.serverContent
  if (!c) return {}
  const interim = c.interimInputTranscription?.text ?? c.interim_input_transcription?.text
  const final = c.inputTranscription?.text ?? c.input_transcription?.text
  return { interim: typeof interim === "string" ? interim : undefined, final: typeof final === "string" ? final : undefined }
}

/**
 * Interim results are the current hypothesis for the words being said (they replace the previous one).
 * If a provider sends small increments instead, they are appended. Decided per message.
 */
export function mergeInterim(previous: string, next: string): string {
  if (!previous) return next
  const p = previous.trim()
  const n = next.trim()
  if (n.startsWith(p) || p.startsWith(n) || n.length >= p.length * 0.6) return next
  return `${previous}${next.startsWith(" ") || previous.endsWith(" ") ? "" : " "}${next}`
}

export class GeminiTranscriber extends EventEmitter {
  readonly source: LiveSource
  private readonly store: TranscriptStore
  private readonly getSession: GeminiTranscriberOptions["getSession"]
  private readonly createSocket: WSFactory
  private readonly retryDelayMs: (attempt: number) => number
  private readonly maxRetries: number
  private readonly now: () => number

  private info: GeminiSessionInfo | null
  private usesLeft = 0
  private ws: WSLike | null = null
  private closingWs: WSLike | null = null
  private ready = false // setupComplete received
  private detector = new TurnDetector()
  private queue: string[] = []
  private stopped = false
  private attempts = 0
  private retryTimer: ReturnType<typeof setTimeout> | null = null
  private segment = 0
  private current: { id: string; text: string; start: number } | null = null
  private turnStart: number | null = null
  private lastSpeechEnd = 0
  /** Use the other API version (v1beta <-> v1alpha) than the server named: set after a refused handshake. */
  private otherVersion = false
  status: TranscriberStatus = "connecting"

  constructor(opts: GeminiTranscriberOptions) {
    super()
    this.source = opts.source
    this.store = opts.store
    this.getSession = opts.getSession
    this.createSocket = opts.createSocket
    this.retryDelayMs = opts.retryDelayMs ?? ((n) => Math.min(10000, 1000 * 2 ** (n - 1)))
    this.maxRetries = opts.maxRetries ?? 6
    this.now = opts.now || Date.now
    this.info = opts.first ?? null
    this.usesLeft = opts.first?.uses ?? (opts.first ? 1 : 0)
  }

  private setStatus(status: TranscriberStatus, message?: string): void {
    this.status = status
    this.emit("status", status, message)
  }

  async start(): Promise<void> {
    this.stopped = false
    await this.connect()
  }

  /** The token can be used again while it has uses left and isn't about to expire. */
  private tokenUsable(): boolean {
    return !!this.info && this.usesLeft > 0 && this.info.expires_at * 1000 - this.now() > 60_000
  }

  private async connect(): Promise<void> {
    if (this.stopped) return
    this.setStatus(this.attempts > 0 ? "reconnecting" : "connecting")
    if (!this.tokenUsable()) {
      try {
        this.info = await this.getSession(this.source)
        this.usesLeft = this.info.uses ?? 1
      } catch (err) {
        this.fail(err instanceof Error ? err.message : String(err))
        return
      }
    }
    if (this.stopped || !this.info) return
    const info = this.info
    this.usesLeft -= 1
    this.ready = false
    const started = this.now()
    const url = this.otherVersion ? otherApiVersion(info.url) : info.url
    const ws = this.createSocket(`${url}?access_token=${encodeURIComponent(info.token)}`, {})
    this.ws = ws
    let opened = false

    ws.on("open", () => {
      if (this.ws !== ws) return
      opened = true
      ws.send(JSON.stringify({ setup: info.setup }))
    })
    ws.on("message", (data) => {
      if (this.ws !== ws && this.closingWs !== ws) return
      this.handleMessage(ws, typeof data === "string" ? data : String(data))
    })
    ws.on("error", (err) => {
      console.warn(`[live:${this.source}] Gemini socket error:`, err?.message)
    })
    ws.on("close", (code, reason) => {
      if (this.ws !== ws) return
      const wasReady = this.ready
      this.ws = null
      this.ready = false
      this.finishSegment()
      if (this.stopped) return
      const lived = Math.round((this.now() - started) / 1000)
      console.warn(`[live:${this.source}] Gemini connection closed (${code} ${String(reason || "")}) after ${lived} s, reconnecting`)
      // Closed before the setup was accepted: the token was refused or used up, so get a new one.
      if (!wasReady) this.usesLeft = 0
      // The connection itself was refused (e.g. 404): Google's docs name both v1beta and v1alpha for
      // token connections, so the next try uses the other one.
      if (!opened && /v1(alpha|beta)/.test(info.url)) {
        this.otherVersion = !this.otherVersion
        console.warn(`[live:${this.source}] Gemini refused the connection; next try: ${this.otherVersion ? otherApiVersion(info.url) : info.url}`)
      }
      // A connection that ran for a while ended normally (Gemini's 10-minute limit): reconnect at once.
      this.scheduleReconnect(wasReady && lived >= 60)
    })
  }

  private scheduleReconnect(planned: boolean): void {
    // The 10-minute limit is a normal end, not a failure.
    this.attempts = planned ? 1 : this.attempts + 1
    if (this.attempts > this.maxRetries) {
      this.fail("Lost the connection to the transcription service.")
      return
    }
    this.setStatus("reconnecting")
    this.retryTimer = setTimeout(
      () => {
        this.retryTimer = null
        void this.connect()
      },
      planned ? 0 : this.retryDelayMs(this.attempts)
    )
  }

  private fail(message: string): void {
    this.stopped = true
    this.setStatus("error", message)
    this.emit("fatal", message)
  }

  private send(obj: unknown): void {
    const msg = JSON.stringify(obj)
    if (this.ws && this.ws.readyState === OPEN && this.ready) {
      this.ws.send(msg)
    } else if (!this.stopped) {
      this.queue.push(msg)
      if (this.queue.length > MAX_QUEUE_CHUNKS) this.queue.splice(0, this.queue.length - MAX_QUEUE_CHUNKS)
    }
  }

  private append(pcm: Int16Array): void {
    const rate = this.info?.sample_rate || 24000
    const data = Buffer.from(pcm.buffer, pcm.byteOffset, pcm.byteLength).toString("base64")
    this.send({ realtimeInput: { audio: { data, mimeType: `audio/pcm;rate=${rate}` } } })
  }

  /** 24 kHz mono PCM16 from the renderer. */
  pushAudio(pcm: Int16Array): void {
    if (this.stopped) return
    const chunkMs = (pcm.length / 24000) * 1000
    const event = this.detector.feed(pcm)
    switch (event.type) {
      case "speech-start":
        this.turnStart = this.now() - 2 * chunkMs
        for (const p of event.preroll) this.append(p)
        this.append(pcm)
        break
      case "speech":
        if (this.turnStart === null) this.turnStart = this.now() - chunkMs
        this.append(pcm)
        break
      case "speech-end":
        this.append(pcm)
        // A pause: Gemini finalizes what it heard right away.
        this.send({ realtimeInput: { audioStreamEnd: true } })
        this.lastSpeechEnd = this.detector.isSpeaking ? this.now() : this.now() - 750
        this.turnStart = this.detector.isSpeaking ? this.now() : null
        break
      default:
        break
    }
  }

  private segmentFor(): { id: string; text: string; start: number } {
    if (!this.current) {
      this.segment += 1
      const id = `g${this.now().toString(36)}-${this.segment}`
      this.current = { id, text: "", start: this.turnStart ?? this.now() }
      this.store.committed(this.source, id)
    }
    return this.current
  }

  /** Close the line being written (connection ended mid-sentence): keep what was heard. */
  private finishSegment(): void {
    const seg = this.current
    if (!seg) return
    this.current = null
    this.store.completed(this.source, seg.id, seg.text)
  }

  private handleMessage(ws: WSLike, raw: string): void {
    let msg: any
    try {
      msg = JSON.parse(raw)
    } catch {
      return
    }
    if (msg.setupComplete !== undefined) {
      if (this.ws !== ws) return
      this.ready = true
      this.attempts = 0
      for (const m of this.queue.splice(0)) ws.send(m)
      this.setStatus("live")
      return
    }
    if (msg.goAway) {
      console.log(`[live:${this.source}] Gemini will close this connection soon (${msg.goAway.timeLeft || "?"})`)
      return
    }
    if (msg.error) {
      console.warn(`[live:${this.source}] Gemini error:`, msg.error?.message || JSON.stringify(msg.error).slice(0, 200))
      return
    }
    const { interim, final } = geminiTranscriptOf(msg)
    if (interim !== undefined && interim.trim()) {
      const seg = this.segmentFor()
      seg.text = mergeInterim(seg.text, interim)
      this.store.partial(this.source, seg.id, seg.text)
    }
    if (final !== undefined) {
      const seg = this.segmentFor()
      const end = Math.max(this.lastSpeechEnd || this.now(), seg.start)
      this.store.setTiming(this.source, seg.id, seg.start, end)
      this.current = null
      this.store.completed(this.source, seg.id, final.trim() ? final : seg.text)
    }
  }

  stop(): void {
    if (this.stopped && !this.ws) return
    if (this.ws && this.ready) this.ws.send(JSON.stringify({ realtimeInput: { audioStreamEnd: true } }))
    this.stopped = true
    if (this.retryTimer) clearTimeout(this.retryTimer)
    this.retryTimer = null
    this.queue = []
    const ws = this.ws
    this.ws = null
    this.closingWs = ws
    if (ws) {
      // Give the last words a moment to be finalized, then close.
      setTimeout(() => {
        ws.close(1000, "stopped")
        if (this.closingWs === ws) this.closingWs = null
        this.finishSegment()
      }, 2500)
    } else {
      this.finishSegment()
    }
    this.setStatus("stopped")
  }
}
