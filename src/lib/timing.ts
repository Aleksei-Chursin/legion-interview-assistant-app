// One short line under a solution: how long the screenshot and the AI took, and which model answered.

export interface SolveTiming {
  captureMs?: number
  aiMs?: number
  firstTextMs?: number
  provider?: string
  model?: string
  streamed?: boolean
  imageKb?: number
}

const sec = (ms: number) => `${(ms / 1000).toFixed(1)} s`
const PROVIDERS: Record<string, string> = { gemini: "Gemini", openai: "OpenAI", anthropic: "Claude" }

export function timingLine(t: SolveTiming | null | undefined): string {
  if (!t || !t.aiMs) return ""
  const parts: string[] = []
  if (t.captureMs) parts.push(`screenshot ${sec(t.captureMs)}`)
  parts.push(`answer ${sec(t.aiMs)}${t.streamed && t.firstTextMs ? ` (first words after ${sec(t.firstTextMs)})` : ""}`)
  const who = [PROVIDERS[t.provider || ""] || t.provider, t.model].filter(Boolean).join(" · ")
  if (who) parts.push(who)
  if (t.provider === "gemini" && !t.streamed) parts.push("not streamed: redeploy the server to stream")
  return parts.join(" · ")
}
