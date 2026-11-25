// Streams a suggested answer from the Legion server (POST /v1/live/answer, server-sent events).

export interface AnswerRequest {
  transcript: { speaker: "interviewer" | "me"; text: string }[]
  context?: string
  profile?: string
}

export interface AnswerDeps {
  apiUrl: string
  token: string
  /** Lets AuthHelper see server error codes (logout, daily limit). */
  inspect?: (status: number, body: string) => void
  fetchImpl?: typeof fetch
}

/** Parses `data:` payloads out of an SSE byte stream. */
export async function* readSse(body: ReadableStream<Uint8Array>): AsyncGenerator<string> {
  const reader = body.getReader()
  const decoder = new TextDecoder()
  let buffer = ""
  const flush = (block: string): string =>
    block
      .split(/\r?\n/)
      .filter((l) => l.startsWith("data:"))
      .map((l) => l.slice(5).replace(/^ /, ""))
      .join("\n")
  while (true) {
    const { value, done } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })
    let match: RegExpExecArray | null
    while ((match = /\r?\n\r?\n/.exec(buffer))) {
      const block = buffer.slice(0, match.index)
      buffer = buffer.slice(match.index + match[0].length)
      const data = flush(block)
      if (data) yield data
    }
  }
  const tail = flush(buffer)
  if (tail) yield tail
}

export async function streamAnswer(
  req: AnswerRequest,
  deps: AnswerDeps,
  onDelta: (text: string) => void,
  signal?: AbortSignal
): Promise<void> {
  const doFetch = deps.fetchImpl || fetch
  const res = await doFetch(`${deps.apiUrl}/v1/live/answer`, {
    method: "POST",
    headers: { authorization: `Bearer ${deps.token}`, "content-type": "application/json" },
    body: JSON.stringify(req),
    signal
  })
  if (!res.ok || !res.body) {
    const text = await res.text().catch(() => "")
    deps.inspect?.(res.status, text)
    let message = `Server error (${res.status})`
    try {
      message = JSON.parse(text)?.error?.message || message
    } catch {
      /* keep default */
    }
    throw new Error(message)
  }
  for await (const data of readSse(res.body as ReadableStream<Uint8Array>)) {
    let event: { delta?: string; done?: boolean; error?: string }
    try {
      event = JSON.parse(data)
    } catch {
      continue
    }
    if (event.error) throw new Error(event.error)
    if (event.delta) onDelta(event.delta)
    if (event.done) return
  }
}
