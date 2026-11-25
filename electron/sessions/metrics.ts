// Delivery metrics computed on the member's computer from transcript timings.

export interface TimedLine {
  speaker: "interviewer" | "me"
  text: string
  startMs?: number
  endMs?: number
}

export interface Metrics {
  has_mic: boolean
  duration_min: number
  questions_asked: number
  talk_share: number | null
  answers: { count: number; avg_sec: number | null; longest_sec: number | null }
  response_latency_sec: number | null
  fillers_per_min: number | null
  filler_counts: Record<string, number>
  interruptions: number
}

const FILLERS: { word: string; re: RegExp }[] = [
  ...["um", "uh", "erm", "hmm"].map((w) => ({ word: w, re: new RegExp(`(?<![\\p{L}])${w}+(?![\\p{L}])`, "giu") })),
  ...["you know", "i mean", "kind of", "sort of", "basically"].map((w) => ({ word: w, re: new RegExp(`(?<![\\p{L}])${w}(?![\\p{L}])`, "giu") })),
  // "like" only as a filler: between commas or pauses
  { word: "like", re: /(?:^|[,.…-]\s*)like\s*(?=,)/gimu },
  ...["эм", "ээ", "э", "ну", "как бы", "типа", "короче", "вот"].map((w) => ({ word: w, re: new RegExp(`(?<![\\p{L}])${w}(?![\\p{L}])`, "giu") }))
]

export function countFillers(text: string): Record<string, number> {
  const out: Record<string, number> = {}
  for (const { word, re } of FILLERS) {
    const n = (text.match(re) || []).length
    if (n) out[word] = (out[word] || 0) + n
  }
  return out
}

const dur = (l: TimedLine) => (l.startMs !== undefined && l.endMs !== undefined && l.endMs >= l.startMs ? l.endMs - l.startMs : 0)
const round = (n: number, d = 1) => Math.round(n * 10 ** d) / 10 ** d

export function computeMetrics(lines: TimedLine[]): Metrics {
  const timed = lines.filter((l) => l.startMs !== undefined && l.endMs !== undefined)
  const hasMic = lines.some((l) => l.speaker === "me")
  const start = timed.length ? Math.min(...timed.map((l) => l.startMs!)) : 0
  const end = timed.length ? Math.max(...timed.map((l) => l.endMs!)) : 0
  const meMs = lines.filter((l) => l.speaker === "me").reduce((n, l) => n + dur(l), 0)
  const themMs = lines.filter((l) => l.speaker === "interviewer").reduce((n, l) => n + dur(l), 0)

  // Answers: consecutive "me" lines after an interviewer line.
  const answers: number[] = []
  const latencies: number[] = []
  let interruptions = 0
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i]
    const prev = lines[i - 1]
    if (prev && prev.speaker !== l.speaker && prev.endMs !== undefined && l.startMs !== undefined && l.startMs < prev.endMs - 300) {
      interruptions++
    }
    if (l.speaker !== "me" || prev?.speaker === "me") continue
    let j = i
    while (j + 1 < lines.length && lines[j + 1].speaker === "me") j++
    const first = lines[i]
    const last = lines[j]
    if (first.startMs !== undefined && last.endMs !== undefined && last.endMs > first.startMs) {
      answers.push((last.endMs - first.startMs) / 1000)
    }
    if (prev?.speaker === "interviewer" && prev.endMs !== undefined && first.startMs !== undefined) {
      const gap = (first.startMs - prev.endMs) / 1000
      if (gap >= 0 && gap < 60) latencies.push(gap)
    }
  }

  const fillerCounts: Record<string, number> = {}
  for (const l of lines.filter((x) => x.speaker === "me")) {
    for (const [w, n] of Object.entries(countFillers(l.text))) fillerCounts[w] = (fillerCounts[w] || 0) + n
  }
  const fillerTotal = Object.values(fillerCounts).reduce((a, b) => a + b, 0)

  return {
    has_mic: hasMic,
    duration_min: round((end - start) / 60000),
    questions_asked: lines.filter((l) => l.speaker === "interviewer" && /\?\s*$/.test(l.text.trim())).length,
    talk_share: hasMic && meMs + themMs > 0 ? round(meMs / (meMs + themMs), 2) : null,
    answers: {
      count: answers.length,
      avg_sec: answers.length ? round(answers.reduce((a, b) => a + b, 0) / answers.length) : null,
      longest_sec: answers.length ? round(Math.max(...answers)) : null
    },
    response_latency_sec: latencies.length ? round(latencies.reduce((a, b) => a + b, 0) / latencies.length) : null,
    fillers_per_min: hasMic && meMs > 0 ? round(fillerTotal / (meMs / 60000)) : null,
    filler_counts: fillerCounts,
    interruptions
  }
}
