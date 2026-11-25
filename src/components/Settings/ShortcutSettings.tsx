// Settings → Keyboard shortcuts: see every shortcut, record a new one, turn one off, or go back to the defaults.
import React, { useCallback, useEffect, useRef, useState } from "react"
import type { ShortcutItem } from "../../types/legion"
import { keyLabel, recordKey } from "../../lib/shortcutKeys"
import { setShortcutList, useShortcuts } from "../../lib/useShortcuts"

const GROUPS = ["Screenshots", "Window", "Live mode", "Display", "App"]

type Note = { kind: "error" | "warning"; text: string }

export function ShortcutSettings({ onRecordingChange }: { onRecordingChange?: (recording: boolean) => void }) {
  const api = window.electronAPI
  const { list, isMac } = useShortcuts()
  const [recording, setRecording] = useState<string | null>(null)
  const [notes, setNotes] = useState<Record<string, Note | undefined>>({})
  const [busy, setBusy] = useState(false)
  const recordingRef = useRef<string | null>(null)

  const note = (id: string, n?: Note) => setNotes((prev) => ({ ...prev, [id]: n }))

  const stop = useCallback(() => {
    if (recordingRef.current) void api.resumeShortcuts?.()
    recordingRef.current = null
    setRecording(null)
    onRecordingChange?.(false)
  }, [api, onRecordingChange])

  const start = (id: string) => {
    recordingRef.current = id
    setRecording(id)
    note(id, undefined)
    onRecordingChange?.(true)
    // While recording, the shortcuts themselves must not fire (Ctrl+Alt+H would hide this window).
    void api.pauseShortcuts?.()
  }

  const save = useCallback(
    async (id: string, accelerator: string) => {
      setBusy(true)
      try {
        const res = await api.setShortcut(id, accelerator)
        if (res.list) setShortcutList(res.list)
        if (!res.ok) {
          note(id, { kind: "error", text: res.error || "Couldn't save that." })
          void api.pauseShortcuts?.() // still recording: keep them quiet
          return
        }
        note(id, res.warning ? { kind: "warning", text: res.warning } : undefined)
        recordingRef.current = null
        setRecording(null)
        onRecordingChange?.(false)
      } finally {
        setBusy(false)
      }
    },
    [api, onRecordingChange]
  )

  useEffect(() => {
    if (!recording) return
    const onKey = (e: KeyboardEvent) => {
      // Capture before the dialog sees it, so Esc cancels the recording instead of closing Settings.
      e.preventDefault()
      e.stopPropagation()
      const r = recordKey(
        {
          key: e.key,
          code: e.code,
          ctrlKey: e.ctrlKey,
          altKey: e.altKey,
          shiftKey: e.shiftKey,
          metaKey: e.metaKey,
          altGraph: e.getModifierState?.("AltGraph"),
        },
        isMac
      )
      if (r.kind === "waiting") return
      if (r.kind === "cancel") return stop()
      if (r.kind === "unsupported") return note(recording, { kind: "error", text: "That key can't be used. Try another." })
      void save(recording, r.kind === "clear" ? "" : r.accelerator)
    }
    window.addEventListener("keydown", onKey, true)
    return () => window.removeEventListener("keydown", onKey, true)
  }, [recording, isMac, save, stop])

  // Leaving Settings mid-recording must give the shortcuts back.
  useEffect(() => () => {
    if (recordingRef.current) void api.resumeShortcuts?.()
  }, [api])

  const resetAll = async () => {
    setBusy(true)
    try {
      const l = await api.resetShortcuts()
      setShortcutList(l)
      setNotes({})
    } finally {
      setBusy(false)
    }
  }

  if (!list) return <p className="text-xs text-white/50">Loading shortcuts...</p>

  const row = (item: ShortcutItem) => {
    const isRec = recording === item.id
    const label = keyLabel(item.accelerator, isMac)
    const n = notes[item.id]
    const changed = item.accelerator !== item.default
    return (
      <div key={item.id} className="py-2" data-testid={`shortcut-${item.id}`}>
        <div className="flex items-start gap-3">
          <span className="flex-1">
            <span className="block text-white/85">{item.label}</span>
            {item.description && <span className="block text-[10px] leading-snug text-white/45">{item.description}</span>}
          </span>
          <button
            type="button"
            onClick={() => (isRec ? stop() : start(item.id))}
            disabled={busy && !isRec}
            aria-label={`Shortcut for ${item.label}`}
            className={`min-w-[112px] rounded border px-2 py-1 text-right font-mono text-[11px] ${
              isRec ? "border-sky-400 bg-sky-500/15 text-sky-200" : "border-white/15 bg-white/5 text-white/90 hover:bg-white/10"
            }`}
          >
            {isRec ? "Press keys..." : label || "Off"}
          </button>
        </div>
        {isRec && <p className="mt-0.5 text-[10px] text-white/45">Esc cancels · Backspace turns it off</p>}
        {(item.state === "taken" || item.state === "invalid") && !isRec && (
          <p className="mt-0.5 text-[10px] text-red-300">{item.problem || "Another program already uses this key. Pick a different one."}</p>
        )}
        {n && <p className={`mt-0.5 text-[10px] ${n.kind === "error" ? "text-red-300" : "text-amber-200"}`}>{n.text}</p>}
        {!n && item.warning && item.state === "ok" && !isRec && <p className="mt-0.5 text-[10px] text-amber-200/80">{item.warning}</p>}
        {changed && !isRec && (
          <button
            type="button"
            className="mt-0.5 text-[10px] text-white/40 hover:text-white/70"
            onClick={() => void save(item.id, item.default)}
          >
            Back to {keyLabel(item.default, isMac) || "off"}
          </button>
        )}
      </div>
    )
  }

  return (
    <div className="space-y-3 text-xs" data-testid="shortcut-settings">
      <p className="text-white/55">
        Shortcuts work anywhere while the app runs, even when another window is in front, so the defaults stay away
        from keys you use while coding. To change one, click its key, then press the new combination. Esc cancels;
        Backspace turns the shortcut off. Changes apply right away.
      </p>
      {GROUPS.map((g) => {
        const items = list.items.filter((i) => i.group === g)
        if (items.length === 0) return null
        return (
          <div key={g}>
            <div className="mb-0.5 text-[10px] uppercase tracking-wide text-white/40">{g}</div>
            <div className="divide-y divide-white/5">{items.map(row)}</div>
          </div>
        )
      })}
      <button
        type="button"
        onClick={() => void resetAll()}
        disabled={busy}
        className="rounded border border-white/15 px-2 py-1 text-[11px] text-white/80 hover:bg-white/10 disabled:opacity-40"
      >
        Reset all to defaults
      </button>
    </div>
  )
}

export default ShortcutSettings
