// One live transcription stream (interviewer audio or your mic) to OpenAI's Realtime API.
//
// The Legion server hands out a short-lived key; audio goes straight from this app to OpenAI.

import { EventEmitter } from "events"
import { TurnDetector } from "./turnDetector"
import { LiveSource, TranscriptStore } from "./transcriptStore"

export interface LiveSessionInfo {
  client_secret: string
  url: string
  model: string
  session?: Record<string, unknown>
}

/** Minimal surface of the `ws` package we rely on (injectable for tests). */
export interface WSLike {
  readyState: number
  send(data: string): void
  close(code?: number, reason?: string): void
  on(event: "open", cb: () => void): void
  on(event: "message", cb: (data: unknown) => void): void
  on(event: "close", cb: (code: number, reason: unknown) => void): void
  on(event: "error", cb: (err: Error) => void): void
}
export type WSFactory = (url: string, headers: Record<string, string>) => WSLike

export type TranscriberStatus = "connecting" | "live" | "reconnecting" | "stopped" | "error"

const OPEN = 1
const MAX_QUEUE_CHUNKS = 60 // ~6 s of audio buffered while (re)connecting

export interface TranscriberOptions {
  source: LiveSource
  store: TranscriptStore
  getSession: (source: LiveSource) => Promise<LiveSessionInfo>
  createSocket: WSFactory
  /** Backoff before reconnect attempt n (1-based). */
  retryDelayMs?: (attempt: number) => number
  maxRetries?: number
  /** Clock, for tests. */
  now?: () => number
}

/**
 * Events: "status" (status, message?), "fatal" (message)
 */
export class RealtimeTranscriber extends EventEmitter {
  readonly source: LiveSource
  private readonly store: TranscriptStore
  private readonly getSession: TranscriberOptions["getSession"]
  private readonly createSocket: WSFactory
  private readonly retryDelayMs: (attempt: number) => number
  private readonly maxRetries: number

  private ws: WSLike | null = null
  private closingWs: WSLike | null = null // still delivers the last transcripts after stop()
  private detector = new TurnDetector()
  private queue: string[] = []
  private stopped = false
  private attempts = 0
  private retryTimer: ReturnType<typeof setTimeout> | null = null
  private pendingAudio = false // appended audio not yet committed
  private readonly now: () => number
  private turnStart: number | null = null
  /** Timings of committed turns waiting for the server's item id, oldest first. */
  private pendingTimings: { start: number; end: number }[] = []
  status: TranscriberStatus = "connecting"

  constructor(opts: TranscriberOptions) {
    super()
    this.source = opts.source
    this.store = opts.store
    this.getSession = opts.getSession
    this.createSocket = opts.createSocket
    this.retryDelayMs = opts.retryDelayMs ?? ((n) => Math.min(10000, 1000 * 2 ** (n - 1)))
    this.maxRetries = opts.maxRetries ?? 6
    this.now = opts.now || Date.now
  }

  private setStatus(status: TranscriberStatus, message?: string): void {
    this.status = status
    this.emit("status", status, message)
  }

  async start(): Promise<void> {
    this.stopped = false
    await this.connect()
  }

  private async connect(): Promise<void> {
    if (this.stopped) return
    this.setStatus(this.attempts > 0 ? "reconnecting" : "connecting")
    let info: LiveSessionInfo
    try {
      info = await this.getSession(this.source)
    } catch (err) {
      // The server refused (quota, logged out, live disabled): don't hammer it.
      const message = err instanceof Error ? err.message : String(err)
      this.fail(message)
      return
    }
    if (this.stopped) return

    const ws = this.createSocket(info.url, { authorization: `Bearer ${info.client_secret}` })
    this.ws = ws

    ws.on("open", () => {
      if (this.ws !== ws) return
      this.attempts = 0
      // The key already carries the session config; repeating it is harmless and covers
      // the case where the key was minted without it.
      if (info.session) this.sendNow({ type: "session.update", session: info.session })
      for (const msg of this.queue.splice(0)) ws.send(msg)
      this.setStatus("live")
    })
    ws.on("message", (data) => {
      if (this.ws !== ws && this.closingWs !== ws) return
      this.handleMessage(typeof data === "string" ? data : String(data))
    })
    ws.on("error", (err) => {
      console.warn(`[live:${this.source}] socket error:`, err?.message)
    })
    ws.on("close", (code) => {
      if (this.ws !== ws) return
      this.ws = null
      if (this.stopped) return
      console.warn(`[live:${this.source}] socket closed (${code}), reconnecting`)
      this.scheduleReconnect()
    })
  }

  private scheduleReconnect(): void {
    this.attempts += 1
    if (this.attempts > this.maxRetries) {
      this.fail("Lost the connection to the transcription service.")
      return
    }
    this.setStatus("reconnecting")
    this.detector.reset()
    this.pendingAudio = false
    this.pendingTimings = []
    this.turnStart = null
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null
      void this.connect()
    }, this.retryDelayMs(this.attempts))
  }

  private fail(message: string): void {
    this.stopped = true
    this.setStatus("error", message)
    this.emit("fatal", message)
  }

  private sendNow(obj: unknown): void {
    if (this.ws && this.ws.readyState === OPEN) this.ws.send(JSON.stringify(obj))
  }

  private send(obj: unknown): void {
    const msg = JSON.stringify(obj)
    if (this.ws && this.ws.readyState === OPEN) {
      this.ws.send(msg)
    } else if (!this.stopped) {
      this.queue.push(msg)
      if (this.queue.length > MAX_QUEUE_CHUNKS) this.queue.splice(0, this.queue.length - MAX_QUEUE_CHUNKS)
    }
  }

  private append(pcm: Int16Array): void {
    const audio = Buffer.from(pcm.buffer, pcm.byteOffset, pcm.byteLength).toString("base64")
    this.send({ type: "input_audio_buffer.append", audio })
    this.pendingAudio = true
  }

  private commit(): void {
    if (!this.pendingAudio) return
    this.send({ type: "input_audio_buffer.commit" })
    this.pendingAudio = false
  }

  /** 24 kHz mono PCM16 from the renderer. */
  pushAudio(pcm: Int16Array): void {
    if (this.stopped) return
    const chunkMs = (pcm.length / 24000) * 1000
    const event = this.detector.feed(pcm)
    switch (event.type) {
      case "speech-start":
        // The detector needs a little voiced audio before it's sure; the turn began one chunk earlier.
        this.turnStart = this.now() - 2 * chunkMs
        for (const p of event.preroll) this.append(p)
        this.append(pcm)
        break
      case "speech":
        if (this.turnStart === null) this.turnStart = this.now() - chunkMs
        this.append(pcm)
        break
      case "speech-end": {
        this.append(pcm)
        const end = this.detector.isSpeaking ? this.now() : this.now() - 750 // the pause that ended the turn
        if (this.pendingAudio) this.pendingTimings.push({ start: this.turnStart ?? end, end: Math.max(end, this.turnStart ?? end) })
        this.turnStart = this.detector.isSpeaking ? this.now() : null
        this.commit()
        break
      }
      default:
        break
    }
  }

  private handleMessage(raw: string): void {
    let msg: any
    try {
      msg = JSON.parse(raw)
    } catch {
      return
    }
    switch (msg.type) {
      case "input_audio_buffer.committed": {
        if (!msg.item_id) break
        this.store.committed(this.source, msg.item_id)
        const timing = this.pendingTimings.shift()
        if (timing) this.store.setTiming(this.source, msg.item_id, timing.start, timing.end)
        break
      }
      case "conversation.item.input_audio_transcription.delta":
        if (msg.item_id) this.store.delta(this.source, msg.item_id, msg.delta || "")
        break
      case "conversation.item.input_audio_transcription.completed":
        if (msg.item_id) this.store.completed(this.source, msg.item_id, msg.transcript || "")
        break
      case "conversation.item.input_audio_transcription.failed":
        if (msg.item_id) this.store.failed(this.source, msg.item_id)
        break
      case "error": {
        const code = msg.error?.code || msg.error?.type || ""
        const message = msg.error?.message || "Transcription error"
        // Committing a too-short buffer is harmless (its timing is dropped); anything else is worth a log line.
        if (code === "input_audio_buffer_commit_empty") this.pendingTimings.shift()
        else console.warn(`[live:${this.source}] ${code}: ${message}`)
        if (/expired|session.*(ended|limit)/i.test(`${code} ${message}`)) this.ws?.close()
        break
      }
      default:
        break
    }
  }

  stop(): void {
    if (this.stopped && !this.ws) return
    this.commit()
    this.stopped = true
    if (this.retryTimer) clearTimeout(this.retryTimer)
    this.retryTimer = null
    this.queue = []
    const ws = this.ws
    this.ws = null
    this.closingWs = ws
    // Give the final commit a moment to be transcribed, then close.
    if (ws) {
      setTimeout(() => {
        ws.close(1000, "stopped")
        if (this.closingWs === ws) this.closingWs = null
      }, 2500)
    }
    this.setStatus("stopped")
  }
}
