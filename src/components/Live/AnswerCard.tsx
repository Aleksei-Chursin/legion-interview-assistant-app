// One suggested answer: the fast one, or the smart one with stages and sources.
import React from "react"
import type { AnswerBlock } from "../../types/legion"
import { Spinner, Thumbs, renderMarkdownLite, splitGist } from "./liveFormat"

const STAGES: Record<string, string> = {
  starting: "Starting...",
  "getting started": "Starting...",
  thinking: "Thinking it through...",
  "searching the web": "Searching the web...",
}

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
  if (block.status === "idle") return null
  const busy = block.status === "thinking" || block.status === "streaming"
  const { body, gist } = splitGist(block.text)
  return (
    <div data-testid={testId} className="space-y-1 rounded-md border border-white/10 bg-white/5 p-2.5">
      <div className="flex items-center gap-2 text-[10px] uppercase tracking-wide text-white/40">
        <span>{title}</span>
        {modeName && <span className="rounded bg-white/10 px-1.5 py-0.5 normal-case tracking-normal text-white/60">{modeName}</span>}
        {block.screen && (
          <span className="normal-case tracking-normal text-white/50" title="Your screen was included">
            🖥 used screen
          </span>
        )}
        {busy && <Spinner />}
        {busy && block.stage && <span className="normal-case tracking-normal text-white/60">{STAGES[block.stage] || `${block.stage}...`}</span>}
        <span className="ml-auto flex items-center gap-1 normal-case tracking-normal">
          {busy && onCancel && (
            <button type="button" onClick={onCancel} className="rounded px-1.5 text-white/60 hover:bg-white/10">
              Cancel
            </button>
          )}
          {block.status === "done" && block.answerId && <Thumbs rating={block.rating} onRate={onRate} label={title} />}
        </span>
      </div>
      {block.status === "error" ? (
        <div role="alert" className="text-red-300">
          {block.error}
        </div>
      ) : body ? (
        <div className="space-y-0.5 text-[13px] leading-relaxed text-white">{renderMarkdownLite(body)}</div>
      ) : (
        <div className="text-white/40">{block.stage ? STAGES[block.stage] || "Working..." : "Thinking..."}</div>
      )}
      {gist && (
        <div data-testid={`${testId}-gist`} className="border-t border-white/10 pt-1 text-[12px] text-sky-200/90">
          » {gist}
        </div>
      )}
      {block.sources && block.sources.length > 0 && (
        <div className="flex flex-wrap gap-x-2 gap-y-0.5 border-t border-white/10 pt-1 text-[11px]">
          <span className="text-white/40">Sources:</span>
          {block.sources.slice(0, 5).map((s, i) => (
            <button key={i} type="button" onClick={() => onOpenLink(s.url)} className="max-w-[220px] truncate text-sky-300 underline-offset-2 hover:underline" title={s.url}>
              {s.title || s.url}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
