// Grabs the display the app is on (or the watched region of it) for screen context.
// Our own window is hidden from captures by setContentProtection, so it never shows up.
import { BrowserWindow, desktopCapturer, screen } from "electron"
import { configHelper } from "../ConfigHelper"
import { fitWithin, regionToRect, validRegion, type Captured } from "./screenContext"

export function createScreenCapture(getWindow: () => BrowserWindow | null): () => Promise<Captured | null> {
  return async () => {
    const win = getWindow()
    const display = win && !win.isDestroyed() ? screen.getDisplayMatching(win.getBounds()) : screen.getPrimaryDisplay()
    const size = {
      width: Math.round(display.size.width * display.scaleFactor),
      height: Math.round(display.size.height * display.scaleFactor)
    }
    const sources = await desktopCapturer.getSources({ types: ["screen"], thumbnailSize: size })
    const source = sources.find((s) => String(s.display_id) === String(display.id)) || sources[0]
    if (!source || source.thumbnail.isEmpty()) return null

    let image = source.thumbnail
    const region = configHelper.loadConfig().liveRegion
    if (validRegion(region)) {
      const { width, height } = image.getSize()
      image = image.crop(regionToRect(region, width, height))
    }
    const { width, height } = image.getSize()
    const target = fitWithin(width, height, 1280)
    const resized = target.width === width ? image : image.resize({ ...target, quality: "good" })
    const tiny = image.resize({ width: 9, height: 8, quality: "good" })
    return {
      jpeg: resized.toJPEG(75),
      hashPixels: { data: new Uint8Array(tiny.toBitmap()), width: 9, height: 8 }
    }
  }
}
