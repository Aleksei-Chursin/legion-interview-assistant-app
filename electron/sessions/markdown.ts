// Export of one interview (debrief, metrics, transcript) as Markdown.
import type { Session } from "./sessionStore"

const pad = (n: number) => String(n).padStart(2, "0")
export function formatDate(ms: number): string {
  const d = new Date(ms)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

const clock = (ms: number, start: number) => {
  const s = Math.max(0, Math.round((ms - start) / 1000))
  return `${pad(Math.floor(s / 60))}:${pad(s % 60)}`
}

export function sessionToMarkdown(s: Session): string {
  const out: string[] = []
  out.push(`# ${s.title}`, "", `${formatDate(s.startedAt)} · ${Math.max(1, Math.round((s.endedAt - s.startedAt) / 60000))} min`, "")

  const m = s.metrics
  out.push("## Delivery", "")
  out.push("| Measure | Value |", "| --- | --- |")
  out.push(`| Questions asked | ${m.questions_asked} |`)
  if (m.has_mic) {
    out.push(`| Your share of talking time | ${m.talk_share === null ? "–" : `${Math.round(m.talk_share * 100)}%`} |`)
    out.push(`| Answers | ${m.answers.count} (average ${m.answers.avg_sec ?? "–"} s, longest ${m.answers.longest_sec ?? "–"} s) |`)
    out.push(`| Time to start answering | ${m.response_latency_sec ?? "–"} s |`)
    out.push(`| Filler words per minute | ${m.fillers_per_min ?? "–"} |`)
    out.push(`| Interruptions | ${m.interruptions} |`)
  } else {
    out.push("| Your answers | Not recorded (microphone was off) |")
  }
  out.push("")

  const d = s.debrief
  if (d) {
    out.push("## Top 3 things to work on", "", ...d.improvements.map((x, i) => `${i + 1}. ${x}`), "")
    if (d.strengths.length) out.push("## What went well", "", ...d.strengths.map((x) => `- ${x}`), "")
    out.push("## Questions", "")
    d.questions.forEach((q, i) => {
      out.push(`### ${i + 1}. ${q.question}`, "")
      out.push(`Scores: structure ${q.scores.structure}/5 · relevance ${q.scores.relevance}/5 · depth ${q.scores.depth}/5`, "")
      out.push(`**What you said:** ${q.answer_summary}`, "", `**Stronger answer:** ${q.better_answer}`, "")
    })
    if (d.next_steps.length) out.push("## Next steps", "", ...d.next_steps.map((x) => `- [ ] ${x}`), "")
    out.push("## Thank-you email", "", `**Subject:** ${d.thank_you_email.subject}`, "", d.thank_you_email.body, "")
  }

  if (s.lines.length) {
    out.push("## Transcript", "")
    const start = s.lines.find((l) => l.startMs !== undefined)?.startMs ?? s.startedAt
    for (const l of s.lines) {
      const t = l.startMs !== undefined ? `[${clock(l.startMs, start)}] ` : ""
      out.push(`${t}**${l.speaker === "me" ? "You" : "Interviewer"}:** ${l.text}`, "")
    }
  }
  return out.join("\n").replace(/\n{3,}/g, "\n\n").trim() + "\n"
}
