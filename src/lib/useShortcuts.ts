// The member's current keyboard shortcuts, shared by every hint in the UI and kept fresh when Settings changes them.
import { useEffect, useState } from "react"
import type { ShortcutList } from "../types/legion"
import { keyLabel, keyParts } from "./shortcutKeys"

let current: ShortcutList | null = null
let loading: Promise<void> | null = null
const listeners = new Set<(list: ShortcutList | null) => void>()
let subscribed = false

function publish(list: ShortcutList | null) {
  current = list
  for (const l of listeners) l(list)
}

function api() {
  return typeof window !== "undefined" ? window.electronAPI : undefined
}

function ensureLoaded() {
  const a = api()
  if (!a?.getShortcuts) return
  if (!subscribed && a.onShortcutsChanged) {
    subscribed = true
    a.onShortcutsChanged((list) => publish(list))
  }
  if (!current && !loading) {
    loading = a
      .getShortcuts()
      .then((list) => publish(list))
      .catch(() => undefined)
      .finally(() => {
        loading = null
      })
  }
}

/** Lets Settings push a list it just received, without waiting for the broadcast. */
export function setShortcutList(list: ShortcutList | null | undefined) {
  if (list) publish(list)
}

export function isMacPlatform(list: ShortcutList | null): boolean {
  if (list?.platform) return list.platform === "darwin"
  return typeof navigator !== "undefined" && /Mac/i.test(navigator.platform || navigator.userAgent || "")
}

export interface ShortcutsView {
  list: ShortcutList | null
  isMac: boolean
  /** Key chips for an action, e.g. ["Ctrl", "Alt", "H"]; empty if it has no shortcut. */
  parts: (id: string) => string[]
  /** "Ctrl+Alt+H" / "⌃⌥H"; "" if it has no shortcut. */
  label: (id: string) => string
}

export function useShortcuts(): ShortcutsView {
  const [list, setList] = useState<ShortcutList | null>(current)
  useEffect(() => {
    listeners.add(setList)
    ensureLoaded()
    if (current) setList(current)
    return () => {
      listeners.delete(setList)
    }
  }, [])
  const isMac = isMacPlatform(list)
  const acc = (id: string) => list?.items.find((i) => i.id === id)?.accelerator || ""
  return {
    list,
    isMac,
    parts: (id) => keyParts(acc(id), isMac),
    label: (id) => keyLabel(acc(id), isMac),
  }
}
