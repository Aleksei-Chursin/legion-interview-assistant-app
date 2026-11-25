// Keyboard scrolling for the overlay. The main process calls window.__legionScroll(±1) for the
// "scroll the answer" shortcuts. It scrolls the page, or, if the page itself can't scroll that way, the biggest
// scrollable box on it (a long code block, the debug output). Returns false when nothing could scroll.

function canScroll(el: Element, dir: 1 | -1): boolean {
  const max = el.scrollHeight - el.clientHeight
  if (max <= 1) return false
  return dir > 0 ? el.scrollTop < max - 1 : el.scrollTop > 0
}

export function scrollTarget(dir: 1 | -1, doc: Document = document): Element | null {
  const page = doc.scrollingElement
  if (page && canScroll(page, dir)) return page
  let best: Element | null = null
  let bestArea = 0
  for (const el of Array.from(doc.querySelectorAll("*"))) {
    if (el === page || el === doc.body) continue
    const overflowY = doc.defaultView?.getComputedStyle(el).overflowY || ""
    if (!/(auto|scroll)/.test(overflowY) || !canScroll(el, dir)) continue
    const area = el.clientWidth * el.clientHeight
    if (area > bestArea) {
      best = el
      bestArea = area
    }
  }
  return best
}

export function scrollPage(dir: 1 | -1, el: Element | null = scrollTarget(dir)): boolean {
  if (!el || !canScroll(el, dir)) return false
  const max = el.scrollHeight - el.clientHeight
  const step = Math.max(80, Math.round(el.clientHeight * 0.6))
  el.scrollTop = Math.max(0, Math.min(max, el.scrollTop + dir * step))
  return true
}

export function installScrollHelper(): void {
  ;(window as unknown as { __legionScroll?: (dir: number) => boolean }).__legionScroll = (dir: number) =>
    scrollPage(dir > 0 ? 1 : -1)
}
