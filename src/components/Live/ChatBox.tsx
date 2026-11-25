// "Ask anything" box with slash commands, and the short thread above it.
import React from "react"
import { COMMANDS } from "../../../electron/live/chat"
import type { ChatMessage } from "../../types/legion"
import { Spinner, Thumbs, renderMarkdownLite, splitGist } from "./liveFormat"

export function ChatBox({
  messages,
  busy,
  onSend,
  onClear,
  onRate,
  inputRef,
}: {
  messages: ChatMessage[]
  busy: boolean
  onSend: (text: string) => void
  onClear: () => void
  onRate: (index: number, r: 1 | -1) => void
  inputRef?: React.RefObject<HTMLInputElement | null>
}) {
  const [text, setText] = React.useState("")
  const [pick, setPick] = React.useState(0)
  const [ratings, setRatings] = React.useState<Record<number, 1 | -1>>({})
  const listRef = React.useRef<HTMLDivElement | null>(null)

  const word = text.startsWith("/") && !text.includes(" ") ? text.toLowerCase() : null
  const suggestions = word !== null ? COMMANDS.filter((c) => c.name.startsWith(word)) : []

  React.useEffect(() => setPick(0), [word])
  // The list can shrink before the effect above resets the pick (fast typing): never point past its end.
  const picked = suggestions.length ? Math.min(pick, suggestions.length - 1) : 0
  React.useEffect(() => {
    if (!messages.length) setRatings({})
  }, [messages.length])
  React.useEffect(() => {
    const el = listRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [messages])

  const send = (value = text) => {
    if (!value.trim() || busy) return
    onSend(value.trim())
    setText("")
  }

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (suggestions.length) {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault()
        setPick((p) => (p + (e.key === "ArrowDown" ? 1 : suggestions.length - 1)) % suggestions.length)
        return
      }
      if (e.key === "Tab") {
        e.preventDefault()
        setText(`${suggestions[picked].name} `)
        return
      }
      if (e.key === "Enter" && suggestions[picked].name !== text.trim()) {
        e.preventDefault()
        const cmd = suggestions[picked].name
        // Commands that work on their own run right away; the others need a few words after them.
        if (["/recap", "/follow", "/clarify", "/deep", "/simpler", "/shorter", "/example"].includes(cmd)) send(cmd)
        else setText(`${cmd} `)
        return
      }
    }
    if (e.key === "Enter") {
      e.preventDefault()
      send()
    }
    if (e.key === "Escape") setText("")
  }

  return (
    <div data-testid="chat" className="space-y-1.5">
      {messages.length > 0 && (
        <div ref={listRef} className="max-h-[180px] space-y-1.5 overflow-y-auto pr-1">
          {messages.map((m, i) => {
            if (m.role === "user")
              return (
                <div key={i} className="text-right">
                  <span className="inline-block rounded bg-sky-500/20 px-2 py-1 text-white/90">{m.display || m.content}</span>
                </div>
              )
            const { body, gist } = splitGist(m.content)
            return (
              <div key={i} data-testid="chat-reply" className={`rounded bg-white/5 px-2 py-1 ${m.status === "error" ? "text-red-300" : "text-white/90"}`}>
                {m.status === "streaming" && !m.content ? <Spinner /> : renderMarkdownLite(body)}
                {gist && <div className="text-[12px] text-sky-200/90">» {gist}</div>}
                {m.status === "done" && m.answerId && (
                  <div className="flex justify-end">
                    <Thumbs
                      rating={ratings[i]}
                      label="Reply"
                      onRate={(r) => {
                        setRatings((x) => ({ ...x, [i]: r }))
                        onRate(i, r)
                      }}
                    />
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}
      <div className="relative flex items-center gap-1.5">
        <input
          ref={inputRef as React.RefObject<HTMLInputElement>}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={onKeyDown}
          maxLength={2000}
          placeholder="Ask anything, or type / for commands"
          aria-label="Ask anything"
          className="flex-1 rounded border border-white/10 bg-black/50 px-2 py-1.5 text-xs text-white placeholder:text-white/35 focus:border-white/30 focus:outline-none"
        />
        <button type="button" onClick={() => send()} disabled={busy || !text.trim()} className="rounded bg-white/90 px-2 py-1.5 text-[11px] font-medium text-black disabled:opacity-40">
          {busy ? <Spinner /> : "Ask"}
        </button>
        {messages.length > 0 && (
          <button type="button" onClick={onClear} className="rounded px-1.5 py-1.5 text-[11px] text-white/50 hover:bg-white/10" title="Clear the conversation">
            Clear
          </button>
        )}
        {suggestions.length > 0 && (
          <ul role="listbox" aria-label="Commands" className="absolute bottom-full left-0 z-10 mb-1 w-72 rounded border border-white/10 bg-black/95 py-1 shadow-lg">
            {suggestions.map((c, i) => (
              <li
                key={c.name}
                role="option"
                aria-selected={i === picked}
                onMouseDown={(e) => {
                  e.preventDefault()
                  setText(`${c.name} `)
                }}
                className={`flex cursor-pointer gap-2 px-2 py-0.5 ${i === picked ? "bg-white/10" : ""}`}
              >
                <span className="font-mono text-white/90">{c.name}</span>
                <span className="text-white/45">{c.help}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  )
}
