// Interview history and debriefs: what went well, the top 3 things to work on, better answers.
import React from "react"
import type { SavedSession, SessionSummary } from "../../types/legion"
import { Sheet, Spinner, formatWhen, pct, scoreClass } from "./liveFormat"

const button = "rounded px-2 py-1 text-[11px] hover:bg-white/10"

/** Tiny line chart of average debrief scores over time (1–5). */
export function ProgressLine({ points }: { points: { avgScore: number }[] }) {
  if (points.length < 2) return null
  const w = 200
  const h = 36
  const xs = points.map((_, i) => (i / (points.length - 1)) * (w - 8) + 4)
  const ys = points.map((p) => h - 4 - ((p.avgScore - 1) / 4) * (h - 8))
  const d = xs.map((x, i) => `${i ? "L" : "M"}${x.toFixed(1)},${ys[i].toFixed(1)}`).join(" ")
  const first = points[0].avgScore
  const last = points[points.length - 1].avgScore
  return (
    <div className="flex items-center gap-2" data-testid="progress">
      <svg width={w} height={h} role="img" aria-label={`Average score went from ${first} to ${last}`}>
        <path d={d} fill="none" stroke="currentColor" strokeWidth={1.5} className="text-sky-300" />
        {xs.map((x, i) => (
          <circle key={i} cx={x} cy={ys[i]} r={2} className="fill-sky-300" />
        ))}
      </svg>
      <span className="text-white/60">
        {first} → <span className={scoreClass(last)}>{last}</span> of 5
      </span>
    </div>
  )
}

export function HistoryDialog({ onClose, openId, debriefFeature, shareFeature }: { onClose: () => void; openId?: string | null; debriefFeature: boolean; shareFeature: boolean }) {
  const api = window.electronAPI
  const [sessions, setSessions] = React.useState<SessionSummary[] | null>(null)
  const [progress, setProgress] = React.useState<{ id: string; startedAt: number; avgScore: number }[]>([])
  const [encrypted, setEncrypted] = React.useState(true)
  const [selected, setSelected] = React.useState<string | null>(openId || null)

  const refresh = React.useCallback(async () => {
    const r = await api.historyList()
    setSessions(r.sessions)
    setProgress(r.progress)
    setEncrypted(r.encrypted)
  }, [api])

  React.useEffect(() => {
    void refresh()
  }, [refresh])
  React.useEffect(() => {
    if (openId) setSelected(openId)
  }, [openId])

  const deleteAll = async () => {
    if (!window.confirm("Delete all saved interviews? This can't be undone.")) return
    await api.historyDeleteAll()
    await refresh()
  }

  return (
    <Sheet title="Interview history" onClose={onClose} wide>
      {selected ? (
        <DebriefView
          id={selected}
          onBack={() => {
            setSelected(null)
            void refresh()
          }}
          debriefFeature={debriefFeature}
          shareFeature={shareFeature}
          onDeleted={() => {
            setSelected(null)
            void refresh()
          }}
        />
      ) : sessions === null ? (
        <Spinner />
      ) : (
        <div className="space-y-2">
          {!encrypted && (
            <div className="rounded border border-amber-400/30 bg-amber-500/10 p-2 text-amber-200">
              Your system has no secure storage, so saved interviews are not encrypted on this computer.
            </div>
          )}
          <ProgressLine points={progress} />
          {sessions.length === 0 ? (
            <div className="rounded border border-dashed border-white/15 p-3 text-center text-white/50">
              No saved interviews yet. Turn on live mode during an interview; when you stop, it's saved here with a debrief.
            </div>
          ) : (
            <ul className="divide-y divide-white/5 rounded border border-white/10" data-testid="history-list">
              {sessions.map((s) => (
                <li key={s.id}>
                  <button type="button" onClick={() => setSelected(s.id)} className="flex w-full items-center gap-2 px-2 py-1.5 text-left hover:bg-white/5">
                    <span className="flex-1 truncate text-white/90">{s.title}</span>
                    <span className="text-white/40">{formatWhen(s.startedAt)}</span>
                    <span className="w-24 text-right">
                      {s.debriefStatus === "running" ? (
                        <span className="text-white/50">Writing...</span>
                      ) : s.avgScore !== null ? (
                        <span className={scoreClass(s.avgScore)}>{s.avgScore} / 5</span>
                      ) : (
                        <span className="text-white/35">{s.debriefStatus === "error" ? "No debrief" : "—"}</span>
                      )}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {sessions.length > 0 && (
            <div className="flex">
              <button type="button" className={`${button} ml-auto text-red-300/80`} onClick={() => void deleteAll()}>
                Delete all
              </button>
            </div>
          )}
        </div>
      )}
    </Sheet>
  )
}

function Metric({ label, value, hint }: { label: string; value: React.ReactNode; hint?: string }) {
  return (
    <div className="rounded bg-white/5 px-2 py-1.5" title={hint}>
      <div className="text-[10px] uppercase tracking-wide text-white/40">{label}</div>
      <div className="text-sm text-white/90">{value}</div>
    </div>
  )
}

export function DebriefView({
  id,
  onBack,
  onDeleted,
  debriefFeature,
  shareFeature,
}: {
  id: string
  onBack: () => void
  onDeleted: () => void
  debriefFeature: boolean
  shareFeature: boolean
}) {
  const api = window.electronAPI
  const [s, setS] = React.useState<SavedSession | null>(null)
  const [error, setError] = React.useState<string | null>(null)
  const [busy, setBusy] = React.useState<null | "debrief" | "share" | "export">(null)
  const [note, setNote] = React.useState<string | null>(null)
  const [showTranscript, setShowTranscript] = React.useState(false)
  const [openQ, setOpenQ] = React.useState<number | null>(null)

  const load = React.useCallback(async () => {
    const r = await api.historyGet(id)
    if (r.ok) setS(r.session)
    else setError(r.error)
  }, [api, id])

  React.useEffect(() => {
    void load()
  }, [load])

  // While a debrief is being written in the background, check back.
  React.useEffect(() => {
    if (s?.debriefStatus !== "running") return
    const t = setInterval(() => void load(), 1500)
    return () => clearInterval(t)
  }, [s?.debriefStatus, load])

  if (error) return <div role="alert" className="text-red-300">{error}</div>
  if (!s) return <Spinner />

  const m = s.metrics
  const d = s.debrief

  const rerun = async () => {
    setBusy("debrief")
    setNote(null)
    setS({ ...s, debriefStatus: "running" })
    const r = await api.historyDebrief(id)
    setBusy(null)
    if (!r.ok) setNote(r.error)
    await load()
  }

  const share = async () => {
    if (!window.confirm("Share this debrief with the Legion? Names, emails, phone numbers, links, amounts and company names are removed first. The transcript is not shared.")) return
    setBusy("share")
    const r = await api.historyShare(id)
    setBusy(null)
    setNote(r.ok ? "Shared with the Legion. Thank you!" : r.error)
    await load()
  }

  const exportMd = async () => {
    setBusy("export")
    const r = await api.historyExport(id)
    setBusy(null)
    if (r.ok) setNote(`Saved to ${r.path}`)
    else if (!r.canceled) setNote(r.error)
  }

  const remove = async () => {
    if (!window.confirm("Delete this interview and its debrief?")) return
    await api.historyDelete(id)
    onDeleted()
  }

  const copyEmail = async () => {
    if (!d) return
    try {
      await navigator.clipboard.writeText(`Subject: ${d.thank_you_email.subject}\n\n${d.thank_you_email.body}`)
      setNote("Email copied.")
    } catch {
      setNote("Couldn't copy. Select the text and copy it instead.")
    }
  }

  return (
    <div className="space-y-3" data-testid="debrief">
      <div className="flex items-center gap-2">
        <button type="button" className={button} onClick={onBack}>
          ← All interviews
        </button>
        <span className="truncate font-semibold">{s.title}</span>
        <span className="text-white/40">
          {formatWhen(s.startedAt)} · {Math.max(1, Math.round((s.endedAt - s.startedAt) / 60000))} min
        </span>
      </div>

      <div className="grid grid-cols-4 gap-1.5" data-testid="metrics">
        <Metric label="Questions" value={m.questions_asked} />
        {m.has_mic ? (
          <>
            <Metric label="You talked" value={pct(m.talk_share)} hint="Your share of the talking time. Around 50–65% is typical for a candidate." />
            <Metric label="Answer length" value={m.answers.avg_sec === null ? "–" : `${m.answers.avg_sec} s`} hint={`Longest: ${m.answers.longest_sec ?? "–"} s. Aim for 1–2 minutes.`} />
            <Metric label="Fillers / min" value={m.fillers_per_min ?? "–"} hint={Object.entries(m.filler_counts).map(([w, n]) => `${w}: ${n}`).join(", ") || "None heard"} />
          </>
        ) : (
          <div className="col-span-3 rounded bg-white/5 px-2 py-1.5 text-white/50">Turn on "Also transcribe my microphone" in Settings to get feedback on how you speak.</div>
        )}
      </div>

      {s.debriefStatus === "running" && (
        <div className="flex items-center gap-2 text-white/60">
          <Spinner /> Writing your debrief...
        </div>
      )}
      {s.debriefStatus === "error" && <div role="alert" className="text-red-300">The debrief couldn't be written: {s.debriefError}</div>}

      {d && (
        <>
          <div>
            <div className="mb-1 font-semibold text-white">Top 3 things to work on</div>
            <ol className="space-y-0.5" data-testid="improvements">
              {d.improvements.map((x, i) => (
                <li key={i} className="text-amber-100/90">
                  {i + 1}. {x}
                </li>
              ))}
            </ol>
          </div>
          {d.strengths.length > 0 && (
            <div>
              <div className="mb-1 font-semibold text-white">What went well</div>
              <ul className="space-y-0.5 text-green-200/90">
                {d.strengths.map((x, i) => (
                  <li key={i}>• {x}</li>
                ))}
              </ul>
            </div>
          )}
          <div>
            <div className="mb-1 font-semibold text-white">Question by question</div>
            <ul className="space-y-1" data-testid="questions">
              {d.questions.map((q, i) => {
                const avg = Math.round(((q.scores.structure + q.scores.relevance + q.scores.depth) / 3) * 10) / 10
                return (
                  <li key={i} className="rounded border border-white/10">
                    <button type="button" className="flex w-full items-center gap-2 px-2 py-1 text-left hover:bg-white/5" onClick={() => setOpenQ(openQ === i ? null : i)} aria-expanded={openQ === i}>
                      <span className="flex-1 text-white/90">{q.question}</span>
                      <span className={scoreClass(avg)}>{avg}</span>
                    </button>
                    {openQ === i && (
                      <div className="space-y-1 border-t border-white/10 p-2">
                        <div className="text-white/50">
                          Structure {q.scores.structure}/5 · Relevance {q.scores.relevance}/5 · Depth {q.scores.depth}/5
                        </div>
                        <div>
                          <span className="text-white/50">What you said: </span>
                          {q.answer_summary}
                        </div>
                        <div>
                          <span className="text-white/50">Stronger answer: </span>
                          <span className="text-sky-100">{q.better_answer}</span>
                        </div>
                      </div>
                    )}
                  </li>
                )
              })}
            </ul>
          </div>
          {d.next_steps.length > 0 && (
            <div>
              <div className="mb-1 font-semibold text-white">Next steps</div>
              <ul className="space-y-0.5">
                {d.next_steps.map((x, i) => (
                  <li key={i}>☐ {x}</li>
                ))}
              </ul>
            </div>
          )}
          <div className="rounded border border-white/10 p-2">
            <div className="mb-1 flex items-center gap-2">
              <span className="font-semibold text-white">Thank-you email</span>
              <button type="button" className={`${button} ml-auto border border-white/15`} onClick={() => void copyEmail()}>
                Copy
              </button>
            </div>
            <div className="text-white/60">Subject: {d.thank_you_email.subject}</div>
            <div className="whitespace-pre-wrap text-white/85">{d.thank_you_email.body}</div>
          </div>
        </>
      )}

      <div>
        <button type="button" className={button} onClick={() => setShowTranscript((x) => !x)} aria-expanded={showTranscript}>
          {showTranscript ? "▾" : "▸"} Transcript ({s.lines.length} lines)
        </button>
        {showTranscript && (
          <div className="mt-1 max-h-[200px] space-y-0.5 overflow-y-auto rounded bg-white/5 p-2" data-testid="transcript">
            {s.lines.map((l, i) => (
              <div key={i}>
                <span className={l.speaker === "me" ? "text-blue-300" : "text-white/50"}>{l.speaker === "me" ? "You" : "Interviewer"}:</span> {l.text}
              </div>
            ))}
          </div>
        )}
      </div>

      {note && <div className="text-white/70" role="status">{note}</div>}
      <div className="flex flex-wrap items-center gap-1.5 border-t border-white/10 pt-2">
        {debriefFeature && (
          <button type="button" className={`${button} border border-white/15`} onClick={() => void rerun()} disabled={busy !== null || s.debriefStatus === "running"}>
            {d ? "Write the debrief again" : "Write debrief"}
          </button>
        )}
        <button type="button" className={`${button} border border-white/15`} onClick={() => void exportMd()} disabled={busy !== null}>
          Save as Markdown
        </button>
        {shareFeature && d && (
          <button type="button" className={`${button} border border-white/15`} onClick={() => void share()} disabled={busy !== null || s.shared}>
            {s.shared ? "Shared" : "Share anonymously with the Legion"}
          </button>
        )}
        <button type="button" className={`${button} ml-auto text-red-300/80`} onClick={() => void remove()}>
          Delete
        </button>
      </div>
    </div>
  )
}
