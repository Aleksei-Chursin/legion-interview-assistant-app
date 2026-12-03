// Shows which kind of question the assistant thinks this is, and lets the member pin one.
import React from "react"
import type { LiveState } from "../../types/legion"

export function ModeChip({ mode, playbooks, onPick }: { mode: LiveState["mode"]; playbooks: { id: string; name: string }[]; onPick: (id: string) => void }) {
  const [open, setOpen] = React.useState(false)
  const ref = React.useRef<HTMLDivElement | null>(null)
  React.useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    window.addEventListener("mousedown", close)
    return () => window.removeEventListener("mousedown", close)
  }, [open])
  if (!playbooks.length) return null
  const name = playbooks.find((p) => p.id === mode.current)?.name || mode.current
  const pinned = mode.pinned !== "auto"
  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`Answer style: ${name}${pinned ? " (fixed)" : " (automatic)"}`}
        className="flex h-7 items-center gap-1 whitespace-nowrap rounded-xl bg-white/[0.08] px-2.5 text-[11.5px] text-white/75 ring-1 ring-inset ring-white/[0.06] hover:bg-white/15"
        title={pinned ? "Answer style is fixed. Click to change." : "Answer style is picked automatically from the question. Click to fix one."}
      >
        {pinned ? "📌" : mode.confident ? "✦" : "?"} {name}
        <span className="text-white/40">▾</span>
      </button>
      {open && (
        <ul role="listbox" aria-label="Answer style" data-popup className="absolute right-0 top-full z-20 mt-1 w-48 rounded-xl border border-white/10 bg-black/95 p-1 shadow-lg">
          <li
            role="option"
            aria-selected={!pinned}
            className={`cursor-pointer px-2 py-1 hover:bg-white/10 ${!pinned ? "text-white" : "text-white/70"}`}
            onClick={() => {
              onPick("auto")
              setOpen(false)
            }}
          >
            Automatic {!pinned && "✓"}
            <div className="text-[10px] text-white/40">Picks the style from each question</div>
          </li>
          {playbooks.map((p) => (
            <li
              key={p.id}
              role="option"
              aria-selected={pinned && mode.pinned === p.id}
              className={`cursor-pointer px-2 py-1 hover:bg-white/10 ${pinned && mode.pinned === p.id ? "text-white" : "text-white/70"}`}
              onClick={() => {
                onPick(p.id)
                setOpen(false)
              }}
            >
              {p.name} {pinned && mode.pinned === p.id && "✓"}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
