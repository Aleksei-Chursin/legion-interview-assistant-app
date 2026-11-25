// Turns a model's free-text solution into the parts the solution view shows.
import { proseOnly } from "./textClean"

export interface ParsedSolution {
  code: string
  thoughts: string[]
  time_complexity: string
  space_complexity: string
}

const DEFAULT_TIME =
  "O(n) - Linear time complexity because we only iterate through the array once. Each element is processed exactly one time, and the hashmap lookups are O(1) operations."
const DEFAULT_SPACE =
  "O(n) - Linear space complexity because we store elements in the hashmap. In the worst case, we might need to store all elements before finding the solution pair."

/** "O(n) because…" → "O(n) - because…"; text without a Big O gets one in front. */
function withNotation(text: string): string {
  if (!/O\([^)]+\)/i.test(text)) return `O(n) - ${text}`
  if (text.includes("-") || text.includes("because")) return text
  const notation = text.match(/O\([^)]+\)/i)![0]
  return `${notation} - ${text.replace(notation, "").trim()}`
}

/** A heading "3. Time complexity" followed by "Time complexity: O(n)…" would repeat the label. */
function complexity(found: string | undefined, label: RegExp): string | null {
  const text = (found || "").trim().replace(label, "").trim()
  return text ? withNotation(text) : null
}

export function parseSolution(responseContent: string): ParsedSolution {
  const codeMatch = responseContent.match(/```(?:[\w+#-]+)?\s*([\s\S]*?)```/)
  const code = codeMatch ? codeMatch[1].trim() : responseContent

  // Everything else is read from the prose, with Markdown and LaTeX turned into plain text
  // ("**Time complexity:** $O(n \log n)$" → "Time complexity: O(n log n)").
  const prose = proseOnly(responseContent)

  let thoughts: string[] = []
  const thoughtsMatch = prose.match(
    /(?:^|\n)[ \t]*(?:\d+\.[ \t]*)?(?:Your Thoughts|My Thoughts|Thoughts|Key Insights|Reasoning|Approach)[ \t]*:?([\s\S]*?)(?=\n[ \t]*(?:\d+\.[ \t]*)?Time complexity|$)/i
  )
  if (thoughtsMatch && thoughtsMatch[1]) {
    const bullets = thoughtsMatch[1].match(/(?:^|\n)\s*(?:[-*•]|\d+\.)\s*(.*)/g)
    thoughts = (bullets || thoughtsMatch[1].split("\n"))
      .map((line) => line.replace(/^\s*(?:[-*•]|\d+\.)\s*/, "").trim())
      .filter(Boolean)
  }

  const timeMatch = prose.match(/Time complexity:?\s*([^\n]+(?:\n[^\n]+)*?)(?=\n\s*(?:\d+\.\s*)?Space complexity|\n\s*\n|$)/i)
  const spaceMatch = prose.match(/Space complexity:?\s*([^\n]+(?:\n[^\n]+)*?)(?=\n\s*\n|\n\s*(?:\d+\.\s*)?[A-Z][\w ]{0,30}:|$)/i)

  return {
    code,
    thoughts: thoughts.length > 0 ? thoughts : ["Solution approach based on efficiency and readability"],
    time_complexity: complexity(timeMatch?.[1], /^Time complexity:?\s*/i) || DEFAULT_TIME,
    space_complexity: complexity(spaceMatch?.[1], /^Space complexity:?\s*/i) || DEFAULT_SPACE,
  }
}
