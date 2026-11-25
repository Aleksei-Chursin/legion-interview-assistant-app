// The one place that decides what the model sees for a live request.

export interface ContextLine {
  speaker: "interviewer" | "me"
  text: string
}

export interface ContextSettings {
  liveProfile: string
  liveNativeLanguage: string
  livePlainEnglish: boolean
  livePinnedMode: string
}

export interface ContextInput {
  action: "answer" | "chat" | "deep" | "recap" | "followups" | "clarify" | "debrief"
  lines: ContextLine[]
  settings: ContextSettings
  previousMode?: string
  problemContext?: string
  docs?: string
  screen?: { data: string; media_type: string } | null
  question?: string
  messages?: { role: "user" | "assistant"; content: string }[]
}

export const BUDGET = {
  lines: 60,
  debriefLines: 1500,
  profile: 2000,
  docs: 4000,
  context: 3000
}

/** Text the prep-pack search uses: what the interviewer said most recently (and the typed question). */
export function searchQuery(lines: ContextLine[], question?: string, n = 2): string {
  const recent = lines.filter((l) => l.speaker === "interviewer").slice(-n).map((l) => l.text)
  return [...recent, question || ""].join(" ").trim()
}

export function buildAssistBody(input: ContextInput): Record<string, unknown> {
  const s = input.settings
  const lines = input.lines.slice(-(input.action === "debrief" ? BUDGET.debriefLines : BUDGET.lines))
  const body: Record<string, unknown> = {
    action: input.action,
    transcript: lines.map((l) => ({ speaker: l.speaker, text: l.text }))
  }
  const put = (key: string, value: string | undefined, max: number) => {
    const v = (value || "").trim()
    if (v) body[key] = v.slice(0, max)
  }
  put("profile", s.liveProfile, BUDGET.profile)
  put("docs", input.docs, BUDGET.docs)
  put("context", input.problemContext, BUDGET.context)
  if (input.action === "answer" || input.action === "chat" || input.action === "deep") {
    put("native_language", s.liveNativeLanguage, 40)
    if (s.livePlainEnglish) body.plain_english = true
    body.playbook = s.livePinnedMode && s.livePinnedMode !== "auto" ? s.livePinnedMode : "auto"
    if (input.previousMode) body.previous_mode = input.previousMode
    if (input.screen) body.screen = input.screen
  }
  if (input.action === "chat") {
    put("question", input.question, 2000)
    if (input.messages?.length) body.messages = input.messages.slice(-12)
  }
  return body
}
