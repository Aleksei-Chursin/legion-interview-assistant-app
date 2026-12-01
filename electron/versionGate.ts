// Blocks this app when the Legion server says its version is no longer supported (see appVersion.ts).
// - Adds the app's version to every request to our server (fetch and the axios client).
// - Asks GET /v1/app/version at start and every hour; any 426 "update_required" answer counts too.
// - Then the window shows a "please update" screen; Windows downloads the update at once and offers
//   "Restart and update", the Mac beta links to the download.
import { app, BrowserWindow, ipcMain } from "electron"
import { EventEmitter } from "events"
import { apiUrl } from "./legionConfig"
import { checkMinVersion, isServerUrl, updateRequiredFrom, withVersionHeader, type UpdateRequired } from "./appVersion"

const CHECK_EVERY_MS = 60 * 60 * 1000
type FetchInit = Parameters<typeof fetch>[1]

let required: UpdateRequired | null = null
export const versionGate = new EventEmitter()

export const appVersion = (): string => app.getVersion()

export function updateRequiredState(): UpdateRequired | null {
  return required
}

/** Puts up the "please update" screen (once; a later answer only fills in a missing version). */
export function markUpdateRequired(next: UpdateRequired): void {
  if (required && (required.minVersion || !next.minVersion)) return
  required = next
  console.log(`Updates: the server needs version ${next.minVersion || "(newer)"}; this is ${appVersion()}`)
  for (const win of BrowserWindow.getAllWindows()) if (!win.isDestroyed()) win.webContents.send("update-required", required)
  versionGate.emit("required", required)
}

/** Looks at a server answer; call it for every response from our server. */
export function inspectServerAnswer(status: number, data: unknown, minHeader?: string | null): void {
  const found = updateRequiredFrom(appVersion(), status, data, minHeader)
  if (found) markUpdateRequired(found)
}

let installed = false

/** Makes every fetch() to our server carry the app version, and notices "update required" answers. */
export function installVersionHeader(): void {
  if (installed) return
  installed = true
  const original = globalThis.fetch.bind(globalThis)
  globalThis.fetch = (async (input: string | URL | Request, init?: FetchInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input?.url
    if (!url || !isServerUrl(url, apiUrl())) return original(input, init)
    // A Request object keeps its own headers; copy them over before adding ours.
    const merged = typeof input === "object" && !(input instanceof URL) && input?.headers && !init?.headers ? { ...init, headers: input.headers } : init
    const res = await original(input, withVersionHeader(merged as { headers?: never }, appVersion()) as FetchInit)
    if (res.status === 426) {
      const data = await res.clone().json().catch(() => ({}))
      inspectServerAnswer(res.status, data, res.headers.get("x-legion-min-app-version"))
    }
    return res
  }) as typeof fetch
}

async function checkNow(): Promise<void> {
  try {
    const res = await fetch(`${apiUrl()}/v1/app/version`)
    if (res.status === 404) return // an older server without the cutoff
    const data = await res.json().catch(() => ({}))
    const found = res.ok ? checkMinVersion(appVersion(), data) : null
    if (found) markUpdateRequired(found)
    else inspectServerAnswer(res.status, data, res.headers.get("x-legion-min-app-version"))
  } catch {
    // Offline: the next request to the server will tell.
  }
}

export function initVersionGate(): void {
  installVersionHeader()
  ipcMain.handle("update:required", () => required)
  void checkNow()
  setInterval(() => void checkNow(), CHECK_EVERY_MS)
}
