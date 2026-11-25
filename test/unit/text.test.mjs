// Solution text: Markdown and LaTeX from newer models turned into plain text the view can show.
import { assert, load, run, test } from "../helpers.mjs"

const { latexToText, stripMath, stripMarkdown, cleanModelText } = load("electron/textClean")
const { parseSolution } = load("electron/solutionParse")

const FENCE = "```"
const GPT_STYLE = [
  "### 1. Code",
  `${FENCE}python`,
  "def solve(a):  # $not math$ **keep me**",
  "    return sorted(a)",
  FENCE,
  "",
  "### 2. Your Thoughts",
  "- **Sort** the array first, so equal values sit together.",
  "- Use a *two-pointer* sweep with `left` and `right`.",
  "",
  "### 3. Time complexity",
  "**Time complexity:** $O(n \\log n)$ because sorting dominates. The sweep is $O(n)$.",
  "",
  "### 4. Space complexity",
  "**Space complexity: $O(1)$** extra space, since we sort in place.",
].join("\n")

test("LaTeX math becomes readable text", () => {
  assert.equal(latexToText("O(n \\log n)"), "O(n log n)")
  assert.equal(latexToText("O(n^{2})"), "O(n^2)")
  assert.equal(latexToText("O(2^{n+1})"), "O(2^(n+1))")
  assert.equal(latexToText("\\mathcal{O}(\\sqrt{n})"), "O(√n)")
  assert.equal(latexToText("O(V + E \\cdot \\log V)"), "O(V + E · log V)")
  assert.equal(latexToText("i \\le j \\times k"), "i ≤ j × k")
  assert.equal(latexToText("\\text{dp}[i][j]"), "dp[i][j]")
  assert.equal(latexToText("\\frac{n}{2}"), "(n)/(2)")
})

test("math delimiters go; a price stays a price", () => {
  assert.equal(stripMath("Time $O(n)$ and space \\(O(1)\\)"), "Time O(n) and space O(1)")
  assert.equal(stripMath("Total: $$O(n^{2})$$"), "Total: O(n^2)")
  assert.equal(stripMath("It costs $5 and $10 a month"), "It costs $5 and $10 a month")
  assert.equal(stripMath("Space complexity: $$"), "Space complexity: ")
})

test("Markdown emphasis and headings go; list markers and maths stay", () => {
  assert.equal(stripMarkdown("### **Time complexity:** fast"), "Time complexity: fast")
  assert.equal(stripMarkdown("- *two-pointer* sweep with `left`"), "- two-pointer sweep with left")
  assert.equal(stripMarkdown("a * b * c and 2*n"), "a * b * c and 2*n")
  assert.equal(stripMarkdown("snake_case_name stays"), "snake_case_name stays")
})

test("code blocks are never touched", () => {
  const out = cleanModelText(GPT_STYLE)
  assert.ok(out.includes("def solve(a):  # $not math$ **keep me**"))
  assert.ok(out.includes("Time complexity: O(n log n) because"))
  assert.ok(!out.includes("**Space"))
})

test("a GPT-5-style answer: code, clean thoughts, complexity without ** or $", () => {
  const p = parseSolution(GPT_STYLE)
  assert.equal(p.code, "def solve(a):  # $not math$ **keep me**\n    return sorted(a)")
  assert.deepEqual(p.thoughts, ["Sort the array first, so equal values sit together.", "Use a two-pointer sweep with left and right."])
  assert.equal(p.time_complexity, "O(n log n) because sorting dominates. The sweep is O(n).")
  assert.equal(p.space_complexity, "O(1) - extra space, since we sort in place.")
})

test("the original plain format still parses the same way", () => {
  const plain = [
    `${FENCE}java`,
    "class S {}",
    FENCE,
    "Your Thoughts:",
    "1. Use a hashmap",
    "2. One pass",
    "Time complexity: O(n) because we look at each element once.",
    "Space complexity: O(n) because the map can hold every element.",
  ].join("\n")
  const p = parseSolution(plain)
  assert.equal(p.code, "class S {}")
  assert.deepEqual(p.thoughts, ["Use a hashmap", "One pass"])
  assert.equal(p.time_complexity, "O(n) because we look at each element once.")
  assert.equal(p.space_complexity, "O(n) because the map can hold every element.")
})

test("missing parts fall back instead of breaking", () => {
  const p = parseSolution("Just some text without structure.")
  assert.equal(p.code, "Just some text without structure.")
  assert.equal(p.thoughts.length, 1)
  assert.match(p.time_complexity, /^O\(n\)/)
})

await run("solution text")
