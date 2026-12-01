// The version cutoff, app side. Plain logic, so it can be tested without Electron (versionGate.ts wires it up).
//
// Every request to the Legion server carries this app's version. When the team marks old versions as
// unsupported (MIN_APP_VERSION on the server), the server answers older apps with 426 "update_required",
// and GET /v1/app/version tells the app the oldest version allowed, so it can say so before anything fails.

export const APP_VERSION_HEADER = "x-legion-app-version"
export const UPDATE_REQUIRED_CODE = "update_required"

export interface UpdateRequired {
  /** The oldest version the server still allows. */
  minVersion: string
  /** What to show; the server's own words when it sent some. */
  message: string
}

/** -1, 0 or 1, comparing x.y.z by number (anything after "-" or "+" is ignored). */
export function compareVersions(a: string, b: string): number {
  const parts = (v: string) => String(v).split(/[-+]/)[0].split(".").map((n) => Number(n) || 0)
  const pa = parts(a)
  const pb = parts(b)
  for (let i = 0; i < 3; i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0)
    if (d) return d < 0 ? -1 : 1
  }
  return 0
}

export const isValidVersion = (v: unknown): v is string => typeof v === "string" && /^\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(v)

export function requiredMessage(current: string, minVersion: string): string {
  return `This version of the app (${current}) is no longer supported. Please update to version ${minVersion} or newer to keep using it.`
}

/** From GET /v1/app/version's answer: whether this version is too old. */
export function checkMinVersion(current: string, info: unknown): UpdateRequired | null {
  const min = (info as { min_version?: unknown } | null)?.min_version
  if (!isValidVersion(min) || compareVersions(current, min) >= 0) return null
  return { minVersion: min, message: requiredMessage(current, min) }
}

/** From any server answer: whether it says "update required". */
type ServerError = { legion_code?: unknown; error?: { message?: unknown } } | null | undefined

export function updateRequiredFrom(current: string, status: number, body: unknown, minHeader?: string | null): UpdateRequired | null {
  const data = body as ServerError
  if (status !== 426 || data?.legion_code !== UPDATE_REQUIRED_CODE) return null
  const min = isValidVersion(minHeader) ? minHeader : ""
  return { minVersion: min, message: min ? requiredMessage(current, min) : String(data?.error?.message || requiredMessage(current, "the newest")) }
}

/** Whether a URL goes to our server (only those get the version header). */
export function isServerUrl(url: string, serverBase: string): boolean {
  try {
    return new URL(url).origin === new URL(serverBase).origin
  } catch {
    return false
  }
}

/** fetch() init with the version header added, whatever shape the headers came in. */
type HeaderInit = { forEach(fn: (v: string, k: string) => void): void } | [string, string][] | Record<string, string>

export function withVersionHeader<T extends { headers?: HeaderInit }>(init: T | undefined, version: string): T & { headers: Record<string, string> } {
  const headers: Record<string, string> = {}
  const given = init?.headers
  if (Array.isArray(given)) for (const [k, v] of given) headers[k] = v
  else if (given && typeof given.forEach === "function") (given as { forEach(fn: (v: string, k: string) => void): void }).forEach((v, k) => (headers[k] = v))
  else if (given) Object.assign(headers, given)
  headers[APP_VERSION_HEADER] = version
  return { ...(init || ({} as T)), headers }
}
