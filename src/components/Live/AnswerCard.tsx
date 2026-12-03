// One suggested answer: the fast one, or the smart one with stages and sources.
// Laid out like a chat turn: the question on top, the answer in large text, and a quiet footer
// with what kind of answer it is, when it came, and thumbs up/down.
import React from "react"
import { Check, Copy, MessageSquareText } from "lucide-react"
import type { AnswerBlock } from "../../types/legion"
import { Spinner, Thumbs, renderMarkdownLite, splitGist } from "./liveFormat"

const STAGES: Record<string, string> = {
  starting: "Starting...",
  "getting started": "Starting...",
  thinking: "Thinking it through...",
  "searching the web": "Searching the web...",
}

const clock = () => new Date().toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })

export function AnswerCard({
  title,
  block,
  modeName,
  onRate,
  onCancel,
  onOpenLink,
  testId,
}: {
  title: string
  block: AnswerBlock
  modeName?: string
  onRate: (r: 1 | -1) => void
  onCancel?: () => void
  onOpenLink: (url: string) => void
  testId: string
}) {
  // When this answer started (a new question or a new answer resets it).
  const at = React.useMemo(clock, [block.answerId, block.question])
  const [copied, setCopied] = React.useState(false)
  if (block.status === "idle") return null
  const busy = block.status === "thinking" || block.status === "streaming"
  const { body, gist } = splitGist(block.text)
  const copy = () => {
    void navigator.clipboard
      ?.writeText(body)
      .then(() => {
        setCopied(true)
        setTimeout(() => setCopied(false), 1500)
      })
      .catch(() => undefined)
  }
  return (
    <div data-testid={testId} className="space-y-2 rounded-xl bg-white/[0.05] px-3 py-2.5">
      <div className="flex items-start gap-2 text-[12px] text-white/50">
        <MessageSquareText size={14} className="mt-0.5 h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
        <span className="min-w-0 flex-1">{block.question || title}</span>
        {body && block.status !== "error" && (
          <button
            type="button"
            onClick={copy}
            aria-label={`Copy ${title.toLowerCase()}`}
            title="Copy"
            className="-mr-1 -mt-0.5 shrink-0 rounded-md bg-white/10 p-1 text-white/60 hover:bg-white/15 hover:text-white"
          >
            {copied ? <Check size={12} className="h-3 w-3" /> : <Copy size={12} className="h-3 w-3" />}
          </button>
        )}
      </div>
      {block.status === "error" ? (
        <div role="alert" className="text-[13px] text-red-300">
          {block.error}
        </div>
      ) : body ? (
        <div data-testid={`${testId}-body`} className="space-y-0.5 text-[14px] leading-relaxed text-white">{renderMarkdownLite(body)}</div>
      ) : (
        <div className="text-[13px] text-white/40">{block.stage ? STAGES[block.stage] || "Working..." : "Thinking..."}</div>
      )}
      {gist && (
        <div data-testid={`${testId}-gist`} className="border-t border-white/10 pt-1.5 text-[12.5px] text-sky-200/90">
          » {gist}
        </div>
      )}
      {block.sources && block.sources.length > 0 && (
        <div className="flex flex-wrap gap-x-2 gap-y-0.5 border-t border-white/10 pt-1.5 text-[11px]">
          <span className="text-white/40">Sources:</span>
          {block.sources.slice(0, 5).map((s, i) => (
            <button key={i} type="button" onClick={() => onOpenLink(s.url)} className="max-w-[220px] truncate text-sky-300 underline-offset-2 hover:underline" title={s.url}>
              {s.title || s.url}
            </button>
          ))}
        </div>
      )}
      <div className="flex items-center gap-1.5 text-[11.5px] text-white/40">
        <span>{title}</span>
        <span aria-hidden="true">·</span>
        <span>{at}</span>
        {modeName && <span className="rounded-md bg-white/10 px-1.5 py-0.5 text-[10.5px] text-white/60">{modeName}</span>}
        {block.screen && (
          <span className="text-white/45" title="Your screen was included">
            🖥 used screen
          </span>
        )}
        {busy && <Spinner />}
        {busy && block.stage && <span className="text-white/60">{STAGES[block.stage] || `${block.stage}...`}</span>}
        {busy && onCancel && (
          <button type="button" onClick={onCancel} className="rounded px-1.5 text-white/60 hover:bg-white/10">
            Cancel
          </button>
        )}
        {block.status === "done" && block.answerId && <Thumbs rating={block.rating} onRate={onRate} label={title} />}
      </div>
    </div>
  )
}
