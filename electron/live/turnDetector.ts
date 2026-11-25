// Energy-based voice activity detection that splits continuous audio into "turns".
//
// The live transcription model needs the app to say when a turn ends (input_audio_buffer.commit).
// We also only send audio while someone is speaking (plus a little padding), which keeps
// transcription costs down: interviews are mostly silence on any one channel.

export interface TurnDetectorOptions {
  /** Silence needed to end a turn. */
  silenceMs?: number
  /** Voiced audio needed before we decide someone started talking (ignores clicks). */
  minSpeechMs?: number
  /** Force a commit during very long monologues so text keeps flowing. */
  maxTurnMs?: number
  /** Audio kept from just before speech starts, so first syllables aren't cut. */
  prerollMs?: number
  /** Absolute floor for "voice" (RMS, 0..1). */
  minThreshold?: number
}

export type TurnEvent =
  | { type: "silence" }
  /** Speech just started: send `preroll` first, then the current chunk. */
  | { type: "speech-start"; preroll: Int16Array[] }
  | { type: "speech" }
  /** Send this chunk, then commit the turn. */
  | { type: "speech-end" }

export function rms(pcm: Int16Array): number {
  if (pcm.length === 0) return 0
  let sum = 0
  for (let i = 0; i < pcm.length; i++) {
    const v = pcm[i] / 32768
    sum += v * v
  }
  return Math.sqrt(sum / pcm.length)
}

export class TurnDetector {
  private readonly silenceMs: number
  private readonly minSpeechMs: number
  private readonly maxTurnMs: number
  private readonly prerollMs: number
  private readonly minThreshold: number

  private noiseFloor = 0.003
  private speaking = false
  private voicedRunMs = 0
  private silentRunMs = 0
  private turnMs = 0
  private preroll: { pcm: Int16Array; ms: number }[] = []

  constructor(opts: TurnDetectorOptions = {}) {
    this.silenceMs = opts.silenceMs ?? 750
    this.minSpeechMs = opts.minSpeechMs ?? 120
    this.maxTurnMs = opts.maxTurnMs ?? 20000
    this.prerollMs = opts.prerollMs ?? 400
    this.minThreshold = opts.minThreshold ?? 0.012
  }

  get isSpeaking(): boolean {
    return this.speaking
  }

  /** Feed one chunk of 24 kHz mono PCM16. */
  feed(pcm: Int16Array, sampleRate = 24000): TurnEvent {
    const ms = (pcm.length / sampleRate) * 1000
    const level = rms(pcm)
    const threshold = Math.max(this.minThreshold, this.noiseFloor * 3)
    const voiced = level > threshold

    if (!this.speaking) {
      // Track background noise only while nobody is talking.
      if (!voiced) this.noiseFloor = this.noiseFloor * 0.95 + level * 0.05
      this.voicedRunMs = voiced ? this.voicedRunMs + ms : 0

      if (this.voicedRunMs >= this.minSpeechMs) {
        this.speaking = true
        this.silentRunMs = 0
        this.turnMs = 0
        const preroll = this.preroll.map((p) => p.pcm)
        this.preroll = []
        this.turnMs += ms
        return { type: "speech-start", preroll }
      }
      this.preroll.push({ pcm, ms })
      let total = this.preroll.reduce((a, p) => a + p.ms, 0)
      while (total > this.prerollMs && this.preroll.length > 1) {
        total -= this.preroll.shift()!.ms
      }
      return { type: "silence" }
    }

    this.turnMs += ms
    this.silentRunMs = voiced ? 0 : this.silentRunMs + ms
    if (this.silentRunMs >= this.silenceMs || this.turnMs >= this.maxTurnMs) {
      const forced = this.silentRunMs < this.silenceMs
      this.speaking = forced // a forced split keeps listening to the same speaker
      this.voicedRunMs = 0
      this.silentRunMs = 0
      this.turnMs = 0
      return { type: "speech-end" }
    }
    return { type: "speech" }
  }

  reset(): void {
    this.speaking = false
    this.voicedRunMs = 0
    this.silentRunMs = 0
    this.turnMs = 0
    this.preroll = []
  }
}
