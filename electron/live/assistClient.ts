// Talks to POST /v1/live/assist: streamed actions (answer, chat, deep) and JSON actions.
import { readSse } from "./answerClient"

export interface AssistDeps {
  apiUrl: string
  token: string
  /** Lets AuthHelper see server error codes (logout, daily limit). */
  inspect?: (status: number, body: string) => void
  fetchImpl?: typeof fetch
}

export type AssistEvent =
  | { meta: { answer_id: string; action: string; mode: string; mode_auto: boolean; mode_confident: boolean; playbook: string | null; version: string | null; screen: boolean } }
  | { stage: string }
  | { delta: string }
  | { sources: { title: string; url: string }[] }
  | { done: true; answer_id: string }
  | { error: string }

async function failure(res: Response, deps: AssistDeps): Promise<Error> {
  const text = await res.text().catch(() => "")
  deps.inspect?.(res.status, text)
  let message = `Server error (${res.status})`
  try {
    message = JSON.parse(text)?.error?.message || message
  } catch {
    /* keep default */
  }
  const err = new Error(message) as Error & { status?: number }
  err.status = res.status
  return err
}

export async function streamAssist(
  body: Record<string, unknown>,
  deps: AssistDeps,
  onEvent: (e: AssistEvent) => void,
  signal?: AbortSignal
): Promise<void> {
  const res = await (deps.fetchImpl || fetch)(`${deps.apiUrl}/v1/live/assist`, {
    method: "POST",
    headers: { authorization: `Bearer ${deps.token}`, "content-type": "application/json" },
    body: JSON.stringify(body),
    signal
  })
  if (!res.ok || !res.body) throw await failure(res, deps)
  for await (const data of readSse(res.body as ReadableStream<Uint8Array>)) {
    let event: AssistEvent
    try {
      event = JSON.parse(data)
    } catch {
      continue
    }
    if ("error" in event) throw new Error(event.error)
    onEvent(event)
    if ("done" in event) return
  }
}

export async function postAssistJson<T = unknown>(
  body: Record<string, unknown>,
  deps: AssistDeps,
  signal?: AbortSignal
): Promise<{ result: T; answer_id: string }> {
  const res = await (deps.fetchImpl || fetch)(`${deps.apiUrl}/v1/live/assist`, {
    method: "POST",
    headers: { authorization: `Bearer ${deps.token}`, "content-type": "application/json" },
    body: JSON.stringify(body),
    signal
  })
  if (!res.ok) throw await failure(res, deps)
  const data = (await res.json()) as { result: T; answer_id: string }
  return { result: data.result, answer_id: data.answer_id }
}

export async function postJson(path: string, body: unknown, deps: AssistDeps): Promise<void> {
  const res = await (deps.fetchImpl || fetch)(`${deps.apiUrl}${path}`, {
    method: "POST",
    headers: { authorization: `Bearer ${deps.token}`, "content-type": "application/json" },
    body: JSON.stringify(body)
  })
  if (!res.ok) throw await failure(res, deps)
}
