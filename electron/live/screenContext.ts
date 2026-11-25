// Screenshots as context for live answers: sent only when the screen changed or the
// conversation points at it, cropped to the watched region when one is set.

export type ScreenPolicy = "smart" | "always" | "never"

/** Region as fractions of the display (0..1), so it survives resolution changes. */
export interface Region {
  x: number
  y: number
  width: number
  height: number
}

export interface Captured {
  /** JPEG bytes, already cropped and resized. */
  jpeg: Buffer
  /** A tiny grayscale-able bitmap (BGRA or RGBA, 4 bytes per pixel) for change detection. */
  hashPixels: { data: Uint8Array; width: number; height: number }
}

/**
 * Difference hash: compare each pixel's brightness with its right neighbour.
 * Needs a (bits+1) x rows bitmap; 9x8 gives 64 bits. Robust to small changes like a blinking cursor.
 */
export function dHash(pixels: Uint8Array, width: number, height: number): string {
  const lum = (x: number, y: number) => {
    const i = (y * width + x) * 4
    // Channel order differs between platforms; equal weights keep it consistent.
    return pixels[i] + pixels[i + 1] + pixels[i + 2]
  }
  let bits = ""
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width - 1; x++) bits += lum(x, y) > lum(x + 1, y) ? "1" : "0"
  }
  let hex = ""
  for (let i = 0; i < bits.length; i += 4) hex += parseInt(bits.slice(i, i + 4).padEnd(4, "0"), 2).toString(16)
  return hex
}

export function hamming(a: string, b: string): number {
  if (a.length !== b.length) return Math.max(a.length, b.length) * 4
  let d = 0
  for (let i = 0; i < a.length; i++) {
    let x = parseInt(a[i], 16) ^ parseInt(b[i], 16)
    while (x) {
      d += x & 1
      x >>= 1
    }
  }
  return d
}

/** Bits (of 64) that must differ before the screen counts as changed. */
export const CHANGE_THRESHOLD = 6

export function shouldAttach(opts: {
  policy: ScreenPolicy
  distance: number | null // null = nothing sent yet
  screenCue: boolean
}): boolean {
  if (opts.policy === "never") return false
  if (opts.policy === "always") return true
  if (opts.distance === null) return true
  if (opts.screenCue) return true
  return opts.distance >= CHANGE_THRESHOLD
}

/** Pixel rectangle for a region on an image of the given size, clamped to the image. */
export function regionToRect(region: Region, imgWidth: number, imgHeight: number) {
  const clamp = (v: number) => Math.min(1, Math.max(0, v))
  const x0 = clamp(region.x)
  const y0 = clamp(region.y)
  const x1 = clamp(region.x + region.width)
  const y1 = clamp(region.y + region.height)
  const x = Math.round(x0 * imgWidth)
  const y = Math.round(y0 * imgHeight)
  return {
    x,
    y,
    width: Math.max(1, Math.round(x1 * imgWidth) - x),
    height: Math.max(1, Math.round(y1 * imgHeight) - y),
  }
}

/** Target size that keeps the aspect ratio with the long side at most `max`. */
export function fitWithin(width: number, height: number, max = 1280) {
  const scale = Math.min(1, max / Math.max(width, height))
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) }
}

export function validRegion(r: unknown): r is Region {
  if (!r || typeof r !== "object") return false
  const { x, y, width, height } = r as Region
  return [x, y, width, height].every((v) => typeof v === "number" && Number.isFinite(v)) &&
    x >= 0 && y >= 0 && width > 0.02 && height > 0.02 && x + width <= 1.0001 && y + height <= 1.0001
}

export class ScreenContext {
  private lastSentHash: string | null = null

  constructor(private readonly capture: () => Promise<Captured | null>) {}

  /** Returns the image to attach (base64 JPEG) or null. Never throws: a failed capture just means no image. */
  async maybeAttach(policy: ScreenPolicy, screenCue: boolean): Promise<{ data: string; media_type: string } | null> {
    if (policy === "never") return null
    let shot: Captured | null = null
    try {
      shot = await this.capture()
    } catch (err) {
      console.warn("[screen] capture failed:", err)
      return null
    }
    if (!shot) return null
    const hash = dHash(shot.hashPixels.data, shot.hashPixels.width, shot.hashPixels.height)
    const distance = this.lastSentHash === null ? null : hamming(hash, this.lastSentHash)
    if (!shouldAttach({ policy, distance, screenCue })) return null
    this.lastSentHash = hash
    return { data: shot.jpeg.toString("base64"), media_type: "image/jpeg" }
  }

  reset(): void {
    this.lastSentHash = null
  }
}
