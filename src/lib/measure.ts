// How big the overlay window must be for a page: its content plus anything that pops out of it
// (menus marked data-popup are absolutely positioned, so the content size alone would cut them off).

export function measureContent(el: HTMLElement): { width: number; height: number } {
  let width = el.scrollWidth
  let height = el.scrollHeight
  const box = el.getBoundingClientRect()
  for (const popup of Array.from(el.querySelectorAll<HTMLElement>("[data-popup]"))) {
    const r = popup.getBoundingClientRect()
    if (r.height === 0 && r.width === 0) continue
    height = Math.max(height, Math.ceil(r.bottom - box.top) + 8)
    width = Math.max(width, Math.ceil(r.right - box.left))
  }
  return { width, height }
}
