// Models like to answer with Markdown emphasis and LaTeX math ("**Time complexity:** $O(n \log n)$").
// The solution view shows plain text, so both are turned into readable text. Code blocks are left alone.

const SYMBOLS: [RegExp, string][] = [
  [/\\(?:cdot|ast)\b/g, "·"],
  [/\\times\b/g, "×"],
  [/\\(?:leq|le)\b/g, "≤"],
  [/\\(?:geq|ge)\b/g, "≥"],
  [/\\(?:neq|ne)\b/g, "≠"],
  [/\\(?:to|rightarrow|implies)\b/g, "→"],
  [/\\leftarrow\b/g, "←"],
  [/\\infty\b/g, "∞"],
  [/\\(?:ldots|cdots|dots)\b/g, "…"],
  [/\\lfloor\b/g, "⌊"],
  [/\\rfloor\b/g, "⌋"],
  [/\\lceil\b/g, "⌈"],
  [/\\rceil\b/g, "⌉"],
  [/\\approx\b/g, "≈"],
  [/\\in\b/g, "∈"],
  [/\\sum\b/g, "Σ"],
]

/** LaTeX math → plain text: O(n \log n) → O(n log n), n^{2} → n^2, \sqrt{n} → √n. */
export function latexToText(math: string): string {
  let s = math
  for (let i = 0; i < 3; i++) {
    // \text{...}, \mathcal{O}, \operatorname{...}: keep what's inside (several passes for nesting)
    s = s.replace(/\\(?:text|textbf|textit|mathrm|mathbf|mathit|mathcal|mathsf|operatorname)\s*\{([^{}]*)\}/g, "$1")
  }
  s = s.replace(/\\sqrt\s*\{([^{}]*)\}/g, (_m, x: string) => (/^\w+$/.test(x) ? `√${x}` : `√(${x})`))
  s = s.replace(/\\frac\s*\{([^{}]*)\}\s*\{([^{}]*)\}/g, "($1)/($2)")
  for (const [re, to] of SYMBOLS) s = s.replace(re, to)
  s = s.replace(/\\(?:left|right|big|Big|bigg|Bigg)\b/g, "")
  s = s.replace(/\\[,;:!]|\\quad\b|\\qquad\b|~/g, " ")
  s = s.replace(/\\([{}$%#&_])/g, "$1")
  s = s.replace(/\^\{([^{}]+)\}/g, (_m, x: string) => (/^\w+$/.test(x) ? `^${x}` : `^(${x})`))
  s = s.replace(/_\{([^{}]+)\}/g, "_$1")
  s = s.replace(/\\([a-zA-Z]+)/g, "$1") // \log, \max, \alpha… → the word
  return s.replace(/[ \t]{2,}/g, " ").trim()
}

/** Math delimiters out: $$…$$, $…$, \(…\), \[…\]. A lone price like "$5" stays. */
export function stripMath(text: string): string {
  return text
    .replace(/\$\$([\s\S]+?)\$\$/g, (_m, x: string) => latexToText(x))
    .replace(/\\\[([\s\S]+?)\\\]/g, (_m, x: string) => latexToText(x))
    .replace(/\\\(([\s\S]+?)\\\)/g, (_m, x: string) => latexToText(x))
    .replace(/\$(?!\s)([^$\n]+?)(?<!\s)\$/g, (_m, x: string) => latexToText(x))
    .replace(/\$\$/g, "")
}

/** Markdown emphasis and headings out, list markers kept: "### **Time complexity:**" → "Time complexity:". */
export function stripMarkdown(text: string): string {
  return text
    .replace(/^[ \t]*#{1,6}[ \t]+/gm, "")
    .replace(/\*\*([^*\n]+?)\*\*/g, "$1")
    .replace(/__([^_\n]+?)__/g, "$1")
    .replace(/(^|[\s(])\*(?!\s)([^*\n]+?)(?<!\s)\*(?=[\s).,:;!?]|$)/gm, "$1$2")
    .replace(/(^|[\s(])_(?!\s)([^_\n]+?)(?<!\s)_(?=[\s).,:;!?]|$)/gm, "$1$2")
    .replace(/`([^`\n]+)`/g, "$1")
    .replace(/\*\*/g, "")
}

const FENCE = /(```[\s\S]*?```)/

/** Cleans the prose parts of a model answer; fenced code blocks pass through untouched. */
export function cleanModelText(text: string, opts: { markdown?: boolean } = {}): string {
  return text
    .split(FENCE)
    .map((part) => {
      if (part.startsWith("```")) return part
      const noMath = stripMath(part)
      return opts.markdown === false ? noMath : stripMarkdown(noMath)
    })
    .join("")
}

/** The prose of an answer without its code blocks (for finding "Time complexity:" and the like). */
export function proseOnly(text: string): string {
  return cleanModelText(text.replace(/```[\s\S]*?```/g, "\n"))
}
