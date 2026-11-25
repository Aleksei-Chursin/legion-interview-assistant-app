// Interview history: each live-mode session saved encrypted on the member's computer.
import type { EncryptedStore } from "../secureStore"
import type { Metrics, TimedLine } from "./metrics"

export interface DebriefQuestion {
  question: string
  answer_summary: string
  scores: { structure: number; relevance: number; depth: number }
  better_answer: string
}

export interface Debrief {
  questions: DebriefQuestion[]
  strengths: string[]
  improvements: string[]
  thank_you_email: { subject: string; body: string }
  next_steps: string[]
}

export type DebriefStatus = "none" | "running" | "done" | "error"

export interface Session {
  id: string
  startedAt: number
  endedAt: number
  title: string
  prepPackId?: string
  prepPackName?: string
  lines: TimedLine[]
  shownAnswers: { question: string; answer: string; kind: "answer" | "deep" | "chat" }[]
  metrics: Metrics
  debrief?: Debrief
  debriefStatus: DebriefStatus
  debriefError?: string
  shared?: boolean
}

export interface SessionSummary {
  id: string
  startedAt: number
  endedAt: number
  title: string
  questions: number
  debriefStatus: DebriefStatus
  avgScore: number | null
}

const INDEX_ID = "sessions-index"

/** Average of all question scores in a debrief (1-5), one decimal. */
export function averageScore(d?: Debrief): number | null {
  if (!d || !d.questions.length) return null
  const all = d.questions.flatMap((q) => [q.scores.structure, q.scores.relevance, q.scores.depth])
  return Math.round((all.reduce((a, b) => a + b, 0) / all.length) * 10) / 10
}

export function sessionTitle(prepPackName: string | undefined, lines: TimedLine[]): string {
  if (prepPackName) return prepPackName
  const q = lines.find((l) => l.speaker === "interviewer" && l.text.trim().length > 12)
  return q ? q.text.trim().slice(0, 60) : "Interview"
}

export class SessionStore {
  constructor(private readonly store: EncryptedStore, private readonly now: () => number = Date.now) {}

  get encrypted(): boolean {
    return this.store.encrypted
  }

  list(): SessionSummary[] {
    return (this.store.read<SessionSummary[]>(INDEX_ID) || []).sort((a, b) => b.startedAt - a.startedAt)
  }

  get(id: string): Session | null {
    return this.store.read<Session>(id)
  }

  save(s: Session): void {
    this.store.write(s.id, s)
    const index = this.list().filter((x) => x.id !== s.id)
    index.push({
      id: s.id,
      startedAt: s.startedAt,
      endedAt: s.endedAt,
      title: s.title,
      questions: s.debrief?.questions.length ?? s.metrics.questions_asked,
      debriefStatus: s.debriefStatus,
      avgScore: averageScore(s.debrief)
    })
    this.store.write(INDEX_ID, index)
  }

  delete(id: string): void {
    this.store.delete(id)
    this.store.write(INDEX_ID, this.list().filter((x) => x.id !== id))
  }

  /** Deletes sessions older than `days` (0 = keep forever). Returns how many were removed. */
  cleanup(days: number): number {
    if (!days || days <= 0) return 0
    const cutoff = this.now() - days * 86400000
    const old = this.list().filter((s) => s.startedAt < cutoff)
    for (const s of old) this.store.delete(s.id)
    if (old.length) this.store.write(INDEX_ID, this.list().filter((s) => s.startedAt >= cutoff))
    return old.length
  }

  /** Scores over time, oldest first, for the progress view. */
  progress(): { id: string; startedAt: number; avgScore: number }[] {
    return this.list()
      .filter((s) => s.avgScore !== null)
      .map((s) => ({ id: s.id, startedAt: s.startedAt, avgScore: s.avgScore as number }))
      .reverse()
  }
}
