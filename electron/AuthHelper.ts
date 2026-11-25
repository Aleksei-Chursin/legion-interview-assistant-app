// AuthHelper.ts — email-code login against the Legion access server.
import { app } from "electron"
import { EventEmitter } from "events"
import { configHelper, APIProvider } from "./ConfigHelper"
import { apiUrl } from "./legionConfig"

export interface AccountProvider {
  id: APIProvider
  name: string
  models: string[]
}

export type Feature = "screen" | "chat" | "actions" | "deep" | "prep" | "debrief" | "debrief_share" | "playbooks"

export interface Account {
  email: string
  default_provider: APIProvider | null
  providers: AccountProvider[]
  usage_today: number
  daily_limit: number
  live?: { enabled: boolean; sessions_today: number; sessions_limit: number }
  features?: Partial<Record<Feature, boolean>>
  playbooks?: { id: string; name: string }[]
  limits?: Record<"deep" | "prep" | "debrief", { used: number; limit: number }>
}

type Result<T> = ({ ok: true } & T) | { ok: false; error: string; loggedOut?: boolean }

// Server error codes that mean "this device no longer has access".
const LOGOUT_CODES = new Set(["session_invalid", "membership_inactive"])
const NETWORK_ERROR = "Can't reach the Legion server. Check your internet connection and try again."

/** Our server always answers errors with JSON; anything else means the app is talking to the wrong address. */
export function serverErrorMessage(status: number, data: any): string {
  if (typeof data?.error?.message === "string" && data.error.message) return data.error.message
  return `Can't find the Legion server at ${apiUrl()} (error ${status}). The server address in the app is probably wrong.`
}

async function readJson(res: Response): Promise<any> {
  try {
    return await res.json()
  } catch {
    return {}
  }
}

class AuthHelper extends EventEmitter {
  private lastServerError: { message: string; at: number } | null = null

  public async requestCode(email: string): Promise<Result<{ message: string }>> {
    try {
      const res = await fetch(`${apiUrl()}/auth/request-code`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email })
      })
      const data = await readJson(res)
      if (!res.ok) return { ok: false, error: serverErrorMessage(res.status, data) }
      return { ok: true, message: data.message || "Check your inbox for the code." }
    } catch {
      return { ok: false, error: NETWORK_ERROR }
    }
  }

  public async verifyCode(email: string, code: string): Promise<Result<{ email: string }>> {
    try {
      const res = await fetch(`${apiUrl()}/auth/verify`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          email,
          code,
          device_name: `${process.platform} · v${app.getVersion()}`
        })
      })
      const data = await readJson(res)
      if (!res.ok || !data.token) {
        return { ok: false, error: serverErrorMessage(res.status, data) }
      }
      configHelper.updateConfig({ sessionToken: data.token, accountEmail: data.email })
      await this.getAccount() // picks a provider the server actually offers
      return { ok: true, email: data.email }
    } catch {
      return { ok: false, error: NETWORK_ERROR }
    }
  }

  /** Validates the session with the server and returns what this member can use. */
  public async getAccount(): Promise<Result<{ account: Account }>> {
    const token = configHelper.loadConfig().sessionToken
    if (!token) return { ok: false, error: "Not logged in", loggedOut: true }
    try {
      const res = await fetch(`${apiUrl()}/v1/me`, {
        headers: { authorization: `Bearer ${token}` }
      })
      const data = await readJson(res)
      if (!res.ok) {
        const loggedOut = LOGOUT_CODES.has(data?.legion_code)
        if (loggedOut) this.handleRevoked(data?.error?.message)
        return { ok: false, error: serverErrorMessage(res.status, data), loggedOut }
      }
      const account = data as Account
      this.syncProvider(account)
      return { ok: true, account }
    } catch {
      return { ok: false, error: NETWORK_ERROR }
    }
  }

  public async logout(): Promise<void> {
    const token = configHelper.loadConfig().sessionToken
    configHelper.updateConfig({ sessionToken: "", accountEmail: "" })
    if (token) {
      fetch(`${apiUrl()}/auth/logout`, {
        method: "POST",
        headers: { authorization: `Bearer ${token}` }
      }).catch(() => undefined)
    }
  }

  /** If the saved provider isn't offered by the server, switch to the server's default. */
  private syncProvider(account: Account): void {
    const config = configHelper.loadConfig()
    const offered = account.providers.find((p) => p.id === config.apiProvider)
    if (offered) return
    const fallback =
      account.providers.find((p) => p.id === account.default_provider) || account.providers[0]
    if (!fallback) return
    const model = fallback.models[0] || ""
    configHelper.updateConfig({
      apiProvider: fallback.id,
      extractionModel: model,
      solutionModel: model,
      debuggingModel: model
    })
  }

  /** Server said the session/membership is gone: forget the token and ask the UI to show the login screen. */
  private handleRevoked(message?: string): void {
    if (!configHelper.hasApiKey()) return
    configHelper.updateConfig({ sessionToken: "" })
    this.emit("auth-required", message || "Please log in again.")
  }

  /**
   * Called for every AI response that went through the server.
   * Remembers our server's own error messages (daily limit, provider disabled...) so the UI
   * can show them instead of a generic "check your API key" text.
   */
  public inspectResponse(status: number, bodyText: string): void {
    if (status < 400) return
    try {
      const data = JSON.parse(bodyText)
      if (!data?.legion_code) return
      this.lastServerError = { message: data.error?.message || "Server error", at: Date.now() }
      if (LOGOUT_CODES.has(data.legion_code)) this.handleRevoked(data.error?.message)
    } catch {
      /* not our JSON */
    }
  }

  /** Returns (and clears) a server error message from the last 30 seconds, if any. */
  public takeRecentServerError(): string | null {
    const e = this.lastServerError
    this.lastServerError = null
    return e && Date.now() - e.at < 30_000 ? e.message : null
  }
}

export const authHelper = new AuthHelper()

/** fetch() for the OpenAI/Anthropic SDKs that lets AuthHelper see our server's error codes. */
export async function authAwareFetch(input: any, init?: any): Promise<Response> {
  const res = await fetch(input, init)
  if (res.status >= 400) {
    const text = await res.clone().text().catch(() => "")
    authHelper.inspectResponse(res.status, text)
  }
  return res
}
