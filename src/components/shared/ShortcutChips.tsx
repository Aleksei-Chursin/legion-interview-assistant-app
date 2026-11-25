// The key chips for one action (e.g. Ctrl · Alt · H), always showing the member's current shortcut.
import React from "react"
import { useShortcuts } from "../../lib/useShortcuts"

export function ShortcutChips({ id, className }: { id: string; className: string }) {
  const { list, parts } = useShortcuts()
  if (!list) return null
  const keys = parts(id)
  if (keys.length === 0) return <span className={className}>off</span>
  return (
    <>
      {keys.map((k, i) => (
        <span key={i} className={className} data-testid={`keys-${id}`}>
          {k}
        </span>
      ))}
    </>
  )
}

export default ShortcutChips
