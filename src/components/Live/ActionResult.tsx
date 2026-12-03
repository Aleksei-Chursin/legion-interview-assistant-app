// Recap, questions to ask, and clarifying questions, shown in one panel.
import React from "react"
import type { ClarifyResult, FollowupsResult, LiveState, RecapResult } from "../../types/legion"
import { X } from "lucide-react"
import { Spinner, Thumbs } from "./liveFormat"

const TITLES = { recap: "Recap", followups: "Questions you could ask", clarify: "Clarify before you answer" }

const STATUS: Record<string, { icon: string; label: string; className: string }> = {
  answered: { icon: "✓", label: "Answered", className: "text-green-300" },
  partial: { icon: "◐", label: "Partly answered", className: "text-yellow-200" },
  open: { icon: "○", label: "Not answered yet", className: "text-white/50" },
}

function list(items: string[] | undefined, testId: string) {
  if (!items?.length) return null
  return (
    <ul data-testid={testId} className="space-y-0.5">
      {items.map((x, i) => (
        <li key={i} className="flex gap-1.5">
          <span className="text-white/40">•</span>
          <span>{x}</span>
        </li>
      ))}
    </ul>
  )
}

export function ActionResult({
  panel,
  onClose,
  onRate,
}: {
  panel: LiveState["panel"]
  onClose: () => void
  onRate: (r: 1 | -1) => void
}) {
  const [rated, setRated] = React.useState<1 | -1 | undefined>(undefined)
  React.useEffect(() => setRated(undefined), [panel.answerId])
  if (!panel.kind) return null
  const title = TITLES[panel.kind]
  let body: React.ReactNode = null
  if (panel.status === "loading") body = <div className="flex items-center gap-2 text-white/50"><Spinner /> Working...</div>
  else if (panel.status === "error") body = <div role="alert" className="text-red-300">{panel.error}</div>
  else if (panel.status === "done" && panel.kind === "recap") {
    const r = panel.result as RecapResult
    body = (
      <div className="space-y-1.5">
        <p className="text-white/90">{r.summary}</p>
        {r.questions?.length > 0 && (
          <ul data-testid="recap-questions" className="space-y-0.5">
            {r.questions.map((q, i) => (
              <li key={i} className="flex gap-1.5">
                <span className={STATUS[q.status]?.className || "text-white/40"} title={STATUS[q.status]?.label}>
                  {STATUS[q.status]?.icon || "•"}
                </span>
                <span>{q.question}</span>
              </li>
            ))}
          </ul>
        )}
        {r.promises?.length > 0 && (
          <div>
            <div className="text-white/50">You promised:</div>
            {list(r.promises, "recap-promises")}
          </div>
        )}
        {r.interviewer_focus?.length > 0 && <div className="text-white/50">They care about: {r.interviewer_focus.join(", ")}</div>}
      </div>
    )
  } else if (panel.status === "done" && panel.kind === "followups") {
    const r = panel.result as FollowupsResult
    body = (
      <div data-testid="followups" className="space-y-1.5">
        {r.groups.map((g, i) => (
          <div key={i}>
            <div className="text-[11px] text-white/50">{g.title}</div>
            {list(g.questions, `followups-${i}`)}
          </div>
        ))}
      </div>
    )
  } else if (panel.status === "done" && panel.kind === "clarify") {
    const r = panel.result as ClarifyResult
    body = (
      <ol data-testid="clarify-questions" className="space-y-1">
        {r.questions.map((q, i) => (
          <li key={i}>
            <div className="text-white/90">
              {i + 1}. {q.question}
            </div>
            {q.why && <div className="pl-4 text-[11px] text-white/45">{q.why}</div>}
          </li>
        ))}
      </ol>
    )
  }
  return (
    <div data-testid="action-result" className="space-y-1.5 rounded-xl bg-white/[0.05] px-3 py-2.5 text-[13px] leading-relaxed">
      <div className="flex items-center gap-2 text-[12px] text-white/50">
        <span className="font-medium">{title}</span>
        {panel.auto && <span className="text-white/40">(they asked if you have questions)</span>}
        <span className="ml-auto flex items-center gap-1">
          {panel.status === "done" && panel.answerId && (
            <Thumbs
              rating={rated}
              label={title}
              onRate={(r) => {
                setRated(r)
                onRate(r)
              }}
            />
          )}
          <button type="button" aria-label={`Close ${title}`} onClick={onClose} className="rounded p-1 text-white/50 hover:bg-white/10 hover:text-white/80">
            <X size={14} className="h-3.5 w-3.5" />
          </button>
        </span>
      </div>
      {body}
    </div>
  )
}
