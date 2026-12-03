// Small display helpers for the live panel (kept free of Electron so they can be tested in a browser).
import React from "react"
import { ThumbsDown, ThumbsUp } from "lucide-react"

/**
 * Answers end with an optional "» ..." line: a one-sentence summary in the member's own language.
 * Returns the answer without it, and the summary on its own.
 */
export function splitGist(text: string): { body: string; gist: string | null } {
  const lines = text.replace(/\s+$/, "").split("\n")
  for (let i = lines.length - 1; i >= 0; i--) {
    const l = lines[i].trim()
    if (!l) continue
    if (l.startsWith("»")) {
      return { body: lines.slice(0, i).join("\n").replace(/\s+$/, ""), gist: l.replace(/^»\s*/, "") || null }
    }
    break
  }
  return { body: text, gist: null }
}

function inline(line: string, key: string): React.ReactNode[] {
  return line.split(/(\*\*[^*]+\*\*|`[^`]+`)/g).map((p, j) => {
    if (p.startsWith("**") && p.endsWith("**") && p.length > 4) return <strong key={`${key}-${j}`}>{p.slice(2, -2)}</strong>
    if (p.startsWith("`") && p.endsWith("`") && p.length > 2)
      return (
        <code key={`${key}-${j}`} className="rounded bg-white/10 px-1 text-[12px]">
          {p.slice(1, -1)}
        </code>
      )
    return <span key={`${key}-${j}`}>{p}</span>
  })
}

/** Very small markdown: bullets, numbered lists, **bold**, `code`, and ``` blocks. */
export function renderMarkdownLite(text: string): React.ReactNode {
  const out: React.ReactNode[] = []
  const lines = text.split("\n")
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i]
    if (raw.trim().startsWith("```")) {
      const code: string[] = []
      i++
      while (i < lines.length && !lines[i].trim().startsWith("```")) code.push(lines[i++])
      out.push(
        <pre key={i} className="my-1 overflow-x-auto rounded bg-black/50 p-2 font-mono text-[11px] leading-snug text-white/90">
          {code.join("\n")}
        </pre>
      )
      continue
    }
    if (!raw.trim()) {
      out.push(<div key={i} className="h-1.5" />)
      continue
    }
    const m = raw.match(/^\s*([-*•]|\d+\.)\s+(.*)$/)
    if (m) {
      out.push(
        <div key={i} className="flex gap-1.5 pl-1">
          <span className="text-white/50">{/\d/.test(m[1]) ? m[1] : "•"}</span>
          <span>{inline(m[2], String(i))}</span>
        </div>
      )
      continue
    }
    const h = raw.match(/^#{1,4}\s+(.*)$/)
    out.push(
      <div key={i} className={h ? "font-semibold text-white" : undefined}>
        {inline(h ? h[1] : raw, String(i))}
      </div>
    )
  }
  return out
}

export const pct = (n: number | null | undefined) => (n === null || n === undefined ? "–" : `${Math.round(n * 100)}%`)

export function formatWhen(ms: number, now = Date.now()): string {
  const d = new Date(ms)
  const days = Math.floor((now - ms) / 86400000)
  const time = d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })
  if (days < 1 && new Date(now).getDate() === d.getDate()) return `Today ${time}`
  if (days < 2) return `Yesterday ${time}`
  return d.toLocaleDateString(undefined, { day: "numeric", month: "short", year: new Date(now).getFullYear() === d.getFullYear() ? undefined : "numeric" })
}

export const scoreClass = (s: number | null) =>
  s === null ? "text-white/40" : s >= 4 ? "text-green-300" : s >= 3 ? "text-yellow-200" : "text-red-300"

export const Key = ({ children }: { children: React.ReactNode }) => (
  <span className="rounded bg-white/10 px-1 py-0.5 text-[10px] leading-none text-white/70">{children}</span>
)

/** A shortcut's keys in one small box, like "⌘ ⇧ ↵" or "Ctrl Alt J". Nothing when the shortcut is off. */
export const Keys = ({ parts }: { parts: string[] }) =>
  parts.length ? (
    <span className="flex items-center gap-1 rounded-md bg-white/10 px-1.5 py-[3px] text-[10px] font-normal leading-none text-white/60" aria-hidden="true">
      {parts.map((k, i) => (
        <span key={i}>{k}</span>
      ))}
    </span>
  ) : null

export function Spinner() {
  return <span className="inline-block h-2.5 w-2.5 animate-spin rounded-full border border-white/30 border-t-white/80" aria-label="working" />
}

/** Thumbs up/down for an answer. */
export function Thumbs({ rating, onRate, label }: { rating?: 1 | -1; onRate: (r: 1 | -1) => void; label: string }) {
  const btn = "rounded p-1 hover:bg-white/10 hover:text-white/80"
  return (
    <span className="flex items-center gap-0.5">
      <button
        type="button"
        aria-label={`${label}: helpful`}
        aria-pressed={rating === 1}
        onClick={() => onRate(1)}
        className={`${btn} ${rating === 1 ? "text-green-300" : "text-white/40"}`}
      >
        <ThumbsUp size={14} className="h-3.5 w-3.5" strokeWidth={1.75} fill={rating === 1 ? "currentColor" : "none"} />
      </button>
      <button
        type="button"
        aria-label={`${label}: not helpful`}
        aria-pressed={rating === -1}
        onClick={() => onRate(-1)}
        className={`${btn} ${rating === -1 ? "text-red-300" : "text-white/40"}`}
      >
        <ThumbsDown size={14} className="h-3.5 w-3.5" strokeWidth={1.75} fill={rating === -1 ? "currentColor" : "none"} />
      </button>
    </span>
  )
}

/** An inline sheet below the panel (the overlay window grows to fit it). Esc closes it. */
export function Sheet({ title, onClose, children, wide }: { title: string; onClose: () => void; children: React.ReactNode; wide?: boolean }) {
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [onClose])
  return (
    <section
      role="dialog"
      aria-label={title}
      className={`${wide ? "w-[620px]" : "w-[560px]"} mt-2 rounded-lg border border-white/10 bg-surface p-3 shadow-lg text-xs text-white backdrop-blur-md`}
    >
      <header className="mb-2 flex items-center gap-2">
        <h2 className="text-sm font-semibold">{title}</h2>
        <button type="button" onClick={onClose} aria-label="Close" className="ml-auto rounded px-2 py-0.5 text-white/60 hover:bg-white/10">
          ✕
        </button>
      </header>
      <div className="max-h-[480px] overflow-y-auto pr-1">{children}</div>
    </section>
  )
}
