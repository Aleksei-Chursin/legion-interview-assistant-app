// Keeps the live transcript from both audio sources in spoken order.

import { EventEmitter } from "events"

export type LiveSource = "system" | "mic"
export type Speaker = "interviewer" | "me"

export interface TranscriptLine {
  id: string
  source: LiveSource
  speaker: Speaker
  text: string
  final: boolean
  at: number
  /** When the speech of this turn started / ended (ms since epoch), from the speech detector. */
  startMs?: number
  endMs?: number
}

const MAX_LINES = 400

export const speakerFor = (source: LiveSource): Speaker => (source === "mic" ? "me" : "interviewer")

/**
 * Events: "change" (any update), "final" (line) when a line's transcript is complete.
 * Lines are keyed by `${source}:${item_id}` because item ids come from separate sessions.
 */
export class TranscriptStore extends EventEmitter {
  private lines: TranscriptLine[] = []
  private byId = new Map<string, TranscriptLine>()
  private seq = 0

  private ensure(source: LiveSource, itemId: string): TranscriptLine {
    const id = `${source}:${itemId}`
    let line = this.byId.get(id)
    if (!line) {
      line = { id, source, speaker: speakerFor(source), text: "", final: false, at: Date.now() + this.seq++ / 1000 }
      this.byId.set(id, line)
      this.lines.push(line)
      if (this.lines.length > MAX_LINES) {
        const dropped = this.lines.splice(0, this.lines.length - MAX_LINES)
        for (const d of dropped) this.byId.delete(d.id)
      }
    }
    return line
  }

  /** A turn was committed (keeps order even before any text arrives). */
  committed(source: LiveSource, itemId: string): void {
    this.ensure(source, itemId)
  }

  delta(source: LiveSource, itemId: string, delta: string): void {
    const line = this.ensure(source, itemId)
    if (line.final || !delta) return
    line.text += delta
    this.emit("change")
  }

  /** Interim words that replace the previous guess (Gemini sends the whole sentence so far each time). */
  partial(source: LiveSource, itemId: string, text: string): void {
    const line = this.ensure(source, itemId)
    if (line.final || line.text === text) return
    line.text = text
    this.emit("change")
  }

  completed(source: LiveSource, itemId: string, transcript: string): void {
    const line = this.ensure(source, itemId)
    line.text = (transcript || line.text).trim()
    line.final = true
    if (!line.text) {
      this.remove(line.id)
    } else {
      this.emit("final", line)
    }
    this.emit("change")
  }

  /** Attaches speech timings to a committed turn. */
  setTiming(source: LiveSource, itemId: string, startMs: number, endMs: number): void {
    const line = this.ensure(source, itemId)
    line.startMs = startMs
    line.endMs = endMs
  }

  /** Every line with text, oldest first, with timings: what gets saved for the debrief. */
  all(): TranscriptLine[] {
    return this.lines.filter((l) => l.text.trim()).map((l) => ({ ...l }))
  }

  failed(source: LiveSource, itemId: string): void {
    const line = this.byId.get(`${source}:${itemId}`)
    if (!line) return
    line.final = true
    if (!line.text.trim()) this.remove(line.id)
    this.emit("change")
  }

  private remove(id: string): void {
    this.byId.delete(id)
    this.lines = this.lines.filter((l) => l.id !== id)
  }

  clear(): void {
    this.lines = []
    this.byId.clear()
    this.emit("change")
  }

  /** Lines with text, oldest first. */
  snapshot(limit = 50): TranscriptLine[] {
    return this.lines.filter((l) => l.text.trim()).slice(-limit).map((l) => ({ ...l }))
  }

  /** What gets sent to the answer model. */
  forAnswer(limit = 60): { speaker: Speaker; text: string }[] {
    return this.snapshot(limit).map((l) => ({ speaker: l.speaker, text: l.text.trim() }))
  }

  /** True if this line is still the latest thing the interviewer said. */
  isLatestFromInterviewer(lineId: string): boolean {
    for (let i = this.lines.length - 1; i >= 0; i--) {
      const l = this.lines[i]
      if (l.speaker !== "interviewer") continue
      if (!l.text.trim() && !l.final) continue
      return l.id === lineId
    }
    return false
  }
}

const QUESTION_START =
  /^(what|why|how|when|where|which|who|whom|whose|can|could|would|will|should|do|does|did|is|are|was|were|have|has|tell|describe|explain|walk|give|share|talk|design|implement|write|imagine|suppose|let's say|any questions)\b/i

// Spoken lead-ins to skip before checking how the sentence starts ("So, what's the ...").
const FILLERS = /^((so|okay|ok|and|alright|all right|right|well|um|uh|then|now|great|cool|perfect|got it|i see|next)\b[\s,.-]*)+/i

/** Rough check for "the interviewer just asked something". */
export function looksLikeQuestion(text: string): boolean {
  const t = text.trim()
  if (t.split(/\s+/).length < 3) return false
  if (/\?\s*["')\]]*$/.test(t)) return true
  // Check the last sentence, since a question often follows small talk.
  const sentences = t.split(/(?<=[.!?])\s+/)
  const last = (sentences[sentences.length - 1] || t).replace(FILLERS, "")
  return QUESTION_START.test(last)
}
