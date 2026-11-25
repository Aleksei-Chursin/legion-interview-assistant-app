// Screenshot → solution in ONE AI call (it used to be two: "read the problem", then "solve it"), with the answer
// streamed so the solution view fills in while the model is still writing.
import { parseSolution, ParsedSolution } from "./solutionParse"
import { proseOnly, stripMarkdown } from "./textClean"

export const SOLVE_SYSTEM =
  "You are an expert coding interview assistant. You read coding problems from screenshots and give clear, correct, optimal solutions."

function fenceTag(language: string): string {
  const tag = (language || "").trim().toLowerCase()
  return /^[\w+#-]{1,20}$/.test(tag) ? tag : ""
}

export function solvePrompt(language: string): string {
  return `The screenshots show a coding problem from a live interview (maybe with starter code). Solve it in ${language}.

Reply in exactly this order, as plain text: no Markdown emphasis (no ** or #), no LaTeX or $ signs.

Problem: the problem in 2 to 4 short sentences, with the key constraints and what to return.

Thoughts:
- 3 to 6 short bullets: the idea, why it works, and the edge cases. Easy to say out loud.

\`\`\`${fenceTag(language)}
the complete solution, with short comments where they help. Keep the function signature from the screenshot if there is one.
\`\`\`

Time complexity: O(...) and one or two sentences why.
Space complexity: O(...) and one or two sentences why.`
}

const NEXT_SECTION = /\n[ \t]*(?:\d+\.[ \t]*)?(?:Your Thoughts|My Thoughts|Thoughts|Key Insights|Reasoning|Approach)\b|\n[ \t]*```/i

/** The "Problem:" part; "" if there isn't one. `complete` = only once the next section has started. */
export function parseProblem(raw: string, complete = false): string {
  // Bold markers around the heading ("**Problem:**") would hide it; nothing after the problem is used here.
  const text = raw.replace(/\*\*|__/g, "")
  const start = text.match(/(?:^|\n)[ \t]*(?:#+[ \t]*)?(?:\d+\.[ \t]*)?Problem(?:[ \t]+statement)?[ \t]*:/i)
  if (!start || start.index === undefined) return ""
  const rest = text.slice(start.index + start[0].length)
  const next = rest.match(NEXT_SECTION)
  if (complete && !next) return ""
  const body = next && next.index !== undefined ? rest.slice(0, next.index) : rest
  return stripMarkdown(body).replace(/\s+/g, " ").trim()
}

export interface SolveResult extends ParsedSolution {
  problem_statement: string
}

export function parseSolveResponse(text: string): SolveResult {
  return { problem_statement: parseProblem(text), ...parseSolution(text) }
}

/**
 * What can be shown while the answer is still arriving. Unlike parseSolution there are no made-up defaults:
 * a part that hasn't started yet is empty. The code shows as it's written, even before its closing ```.
 */
export function parsePartialSolve(text: string): SolveResult {
  let code = ""
  const open = text.match(/```[\w+#-]*[ \t]*\n/)
  if (open && open.index !== undefined) {
    const after = text.slice(open.index + open[0].length)
    const close = after.indexOf("```")
    code = (close >= 0 ? after.slice(0, close) : after.replace(/`{1,2}$/, "")).replace(/\s+$/, "")
  }

  // Thoughts: everything between "Thoughts:" and the code (or the complexities), as bullets.
  let thoughts: string[] = []
  const prose = proseOnly(open && open.index !== undefined && !text.slice(open.index + 3).includes("```") ? text.slice(0, open.index) : text)
  const t = prose.match(
    /(?:^|\n)[ \t]*(?:\d+\.[ \t]*)?(?:Your Thoughts|My Thoughts|Thoughts|Key Insights|Reasoning|Approach)[ \t]*:?([\s\S]*?)(?=\n[ \t]*(?:\d+\.[ \t]*)?Time complexity|$)/i
  )
  if (t && t[1]) {
    thoughts = t[1]
      .split("\n")
      .map((line) => line.replace(/^\s*(?:[-*•]|\d+\.)\s*/, "").trim())
      .filter(Boolean)
  }

  const time = prose.match(/Time complexity:?[ \t]*([^\n]*)/i)?.[1]?.trim() || ""
  const space = prose.match(/Space complexity:?[ \t]*([^\n]*)/i)?.[1]?.trim() || ""
  return { problem_statement: parseProblem(text, true), code, thoughts, time_complexity: time, space_complexity: space }
}

/** Screenshots larger than this (long edge, pixels) are scaled down before sending: faster upload, same reading. */
export const MAX_IMAGE_EDGE = 1920

export function scaledSize(width: number, height: number, maxEdge = MAX_IMAGE_EDGE): { width: number; height: number } | null {
  if (!(width > 0 && height > 0)) return null
  const long = Math.max(width, height)
  if (long <= maxEdge) return null
  const k = maxEdge / long
  return { width: Math.round(width * k), height: Math.round(height * k) }
}

/** Reads server-sent events ("data: {...}" lines) from a stream that arrives in arbitrary pieces. */
export class SseReader {
  private buffer = ""

  push(chunk: string): unknown[] {
    this.buffer += chunk
    const lines = this.buffer.split(/\r?\n/)
    this.buffer = lines.pop() ?? ""
    return lines.flatMap((l) => SseReader.parse(l))
  }

  end(): unknown[] {
    const rest = this.buffer
    this.buffer = ""
    return SseReader.parse(rest)
  }

  private static parse(line: string): unknown[] {
    const m = line.match(/^data:\s?(.*)$/)
    if (!m || !m[1].trim() || m[1].trim() === "[DONE]") return []
    try {
      return [JSON.parse(m[1])]
    } catch {
      return []
    }
  }
}

/** Text of one Gemini stream event, without "thought" parts. */
export function geminiEventText(event: unknown): string {
  const parts = (event as { candidates?: Array<{ content?: { parts?: Array<{ text?: string; thought?: boolean }> } }> })
    ?.candidates?.[0]?.content?.parts
  if (!Array.isArray(parts)) return ""
  return parts
    .filter((p) => p && !p.thought && typeof p.text === "string")
    .map((p) => p.text as string)
    .join("")
}

/** Error message inside a stream event, if Gemini sent one. */
export function geminiEventError(event: unknown): string | null {
  const e = (event as { error?: { message?: string } })?.error
  return e ? e.message || "The AI provider returned an error." : null
}
