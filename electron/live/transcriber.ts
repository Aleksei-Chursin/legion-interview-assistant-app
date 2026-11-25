// Picks the transcription service the Legion server set up: OpenAI Realtime or Gemini Live.
// The first session request says which one; from then on this is just the chosen transcriber.

import { EventEmitter } from "events"
import { GeminiSessionInfo, GeminiTranscriber } from "./geminiTranscriber"
import { LiveSessionInfo, RealtimeTranscriber, TranscriberStatus, WSFactory } from "./realtimeTranscriber"
import { LiveSource, TranscriptStore } from "./transcriptStore"

export type AnySessionInfo = LiveSessionInfo | GeminiSessionInfo

export const isGeminiSession = (info: unknown): info is GeminiSessionInfo =>
  (info as { provider?: string } | null)?.provider === "gemini"

export interface LiveTranscriberOptions {
  source: LiveSource
  store: TranscriptStore
  getSession: (source: LiveSource) => Promise<AnySessionInfo>
  createSocket: WSFactory
  retryDelayMs?: (attempt: number) => number
  maxRetries?: number
  now?: () => number
}

/** Events: "status" (status, message?), "fatal" (message) — the same as either transcriber's. */
export class LiveTranscriber extends EventEmitter {
  readonly source: LiveSource
  status: TranscriberStatus = "connecting"
  /** "openai" or "gemini" once known. */
  provider: "openai" | "gemini" | null = null
  private inner: RealtimeTranscriber | GeminiTranscriber | null = null
  private stopped = false

  constructor(private readonly opts: LiveTranscriberOptions) {
    super()
    this.source = opts.source
  }

  private setStatus(status: TranscriberStatus, message?: string): void {
    this.status = status
    this.emit("status", status, message)
  }

  async start(): Promise<void> {
    this.stopped = false
    this.setStatus("connecting")
    let info: AnySessionInfo
    try {
      info = await this.opts.getSession(this.source)
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      this.stopped = true
      this.setStatus("error", message)
      this.emit("fatal", message)
      return
    }
    if (this.stopped) return
    const common = {
      source: this.source,
      store: this.opts.store,
      createSocket: this.opts.createSocket,
      retryDelayMs: this.opts.retryDelayMs,
      maxRetries: this.opts.maxRetries,
      now: this.opts.now,
    }
    if (isGeminiSession(info)) {
      this.provider = "gemini"
      this.inner = new GeminiTranscriber({
        ...common,
        first: info,
        getSession: async (s) => {
          const next = await this.opts.getSession(s)
          if (!isGeminiSession(next)) throw new Error("The server switched transcription services. Turn live mode off and on again.")
          return next
        },
      })
    } else {
      this.provider = "openai"
      let first: LiveSessionInfo | null = info
      this.inner = new RealtimeTranscriber({
        ...common,
        getSession: async (s) => {
          if (first) {
            const f = first
            first = null
            return f
          }
          const next = await this.opts.getSession(s)
          if (isGeminiSession(next)) throw new Error("The server switched transcription services. Turn live mode off and on again.")
          return next
        },
      })
    }
    console.log(`[live:${this.source}] transcription by ${this.provider === "gemini" ? "Gemini" : "OpenAI"} (${info.model})`)
    const inner = this.inner
    inner.on("status", (status: TranscriberStatus, message?: string) => this.setStatus(status, message))
    inner.on("fatal", (message: string) => this.emit("fatal", message))
    await inner.start()
  }

  pushAudio(pcm: Int16Array): void {
    this.inner?.pushAudio(pcm)
  }

  stop(): void {
    this.stopped = true
    if (this.inner) this.inner.stop()
    else this.setStatus("stopped")
  }
}
