// How tall the overlay window may be: as tall as its content, but never past the bottom of the screen.
// Anything longer scrolls inside the window instead of needing Ctrl+Up/Down to move it.

export interface WorkArea {
  x: number
  y: number
  width: number
  height: number
}

/** Window height for `content` px of content when the window's top is at `top`. */
export function fitHeight(content: number, top: number, area: WorkArea, margin = 8, min = 320): number {
  const room = area.y + area.height - margin - top
  return Math.ceil(Math.min(content, Math.max(min, room)))
}
