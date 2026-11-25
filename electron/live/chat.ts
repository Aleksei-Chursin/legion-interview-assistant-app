// The typed-question thread and its slash commands.

export type ChatAction = "recap" | "followups" | "clarify" | "deep"

export type ParsedInput =
  | { kind: "action"; action: ChatAction; extra?: string }
  | { kind: "chat"; question: string; display: string }
  | { kind: "empty" }

export const COMMANDS: { name: string; help: string }[] = [
  { name: "/recap", help: "Where the interview stands" },
  { name: "/follow", help: "Questions to ask them" },
  { name: "/clarify", help: "Clarifying questions for the current one" },
  { name: "/deep", help: "Think harder about the current question" },
  { name: "/star", help: "Turn a story into a STAR answer" },
  { name: "/simpler", help: "Rephrase the last answer in simpler English" },
  { name: "/shorter", help: "Make the last answer shorter" },
  { name: "/example", help: "Add a concrete example to the last answer" },
  { name: "/explain", help: "Explain a term the interviewer used" },
]

export function parseCommand(raw: string, lastAnswer = ""): ParsedInput {
  const input = raw.trim()
  if (!input) return { kind: "empty" }
  const m = input.match(/^\/([a-z]+)\b\s*([\s\S]*)$/i)
  if (!m) return { kind: "chat", question: input, display: input }
  const cmd = m[1].toLowerCase()
  const rest = m[2].trim()
  const last = lastAnswer ? `\n\nYour last suggested answer was:\n${lastAnswer.slice(0, 1500)}` : ""
  switch (cmd) {
    case "recap":
      return { kind: "action", action: "recap" }
    case "follow":
    case "followup":
    case "followups":
    case "ask":
      return { kind: "action", action: "followups" }
    case "clarify":
      return { kind: "action", action: "clarify" }
    case "deep":
    case "think":
      return { kind: "action", action: "deep", extra: rest || undefined }
    case "star":
      return {
        kind: "chat",
        display: input,
        question: rest
          ? `Turn this into a short STAR answer I can say (situation, task, action, result), using only these facts: ${rest}`
          : "Turn my most relevant story into a short STAR answer for the current question.",
      }
    case "simpler":
      return { kind: "chat", display: input, question: `Rephrase the last answer in simpler English: short sentences, common words, same meaning.${last}` }
    case "shorter":
      return { kind: "chat", display: input, question: `Make the last answer shorter: at most two sentences I can say.${last}` }
    case "example":
      return { kind: "chat", display: input, question: `Add one concrete example to the last answer, without inventing experience I don't have.${last}` }
    case "explain":
      return rest
        ? { kind: "chat", display: input, question: `Explain "${rest}" in one or two sentences, then one line on how I could use it in my answer.` }
        : { kind: "chat", display: input, question: "Explain the last technical term the interviewer used, in one or two sentences." }
    default:
      return { kind: "chat", question: input, display: input }
  }
}

export interface ChatMessage {
  role: "user" | "assistant"
  content: string
  /** What the member typed (may differ from the question sent, e.g. a slash command). */
  display?: string
  status?: "streaming" | "done" | "error"
  answerId?: string
}

/** Keeps the last few exchanges for context ("and the second one?"). */
export class ChatThread {
  messages: ChatMessage[] = []
  constructor(private readonly maxExchanges = 6) {}

  add(m: ChatMessage): ChatMessage {
    this.messages.push(m)
    return m
  }

  /** History sent to the server: finished messages only, last N exchanges. */
  history(): { role: "user" | "assistant"; content: string }[] {
    return this.messages
      .filter((m) => m.status !== "error" && m.status !== "streaming" && m.content.trim())
      .slice(-this.maxExchanges * 2)
      .map((m) => ({ role: m.role, content: m.content }))
  }

  clear(): void {
    this.messages = []
  }
}
