// Screenshot solving: one prompt, the answer parsed as it streams in, smaller images, Gemini's event stream.
import { assert, load, run, test } from "../helpers.mjs"

const { timingLine } = load("src/lib/timing")
const { solvePrompt, parseProblem, parseSolveResponse, parsePartialSolve, scaledSize, SseReader, geminiEventText, geminiEventError } = load("electron/solveRequest")

const F = "```"
const ANSWER = [
  "Problem: Given an array of integers and a target, return the indices of the two numbers that add up to the target.",
  "Exactly one answer exists; n is up to 10^4.",
  "",
  "Thoughts:",
  "- Keep a map from value to index while walking the array.",
  "- For each number, check whether target minus it is already in the map.",
  "- One pass, so it's fast; the map handles duplicates because we check before inserting.",
  "",
  `${F}python`,
  "def two_sum(nums, target):",
  "    seen = {}",
  "    for i, x in enumerate(nums):",
  "        if target - x in seen:",
  "            return [seen[target - x], i]",
  "        seen[x] = i",
  F,
  "",
  "Time complexity: O(n) because we look at each number once and map lookups are O(1).",
  "Space complexity: O(n) because the map can hold every number.",
].join("\n")

test("prompt: one request asks for problem, thoughts, code and complexity, as plain text", () => {
  const p = solvePrompt("python")
  for (const part of ["Problem:", "Thoughts:", `${F}python`, "Time complexity:", "Space complexity:", "no LaTeX"]) assert.ok(p.includes(part), part)
  assert.ok(solvePrompt("C++ (gcc)").includes(`${F}\n`), "odd language names don't break the code fence")
})

test("full answer: problem statement plus the usual parts", () => {
  const r = parseSolveResponse(ANSWER)
  assert.match(r.problem_statement, /^Given an array of integers .* n is up to 10\^4\.$/)
  assert.ok(!r.problem_statement.includes("Thoughts"))
  assert.match(r.code, /^def two_sum/)
  assert.equal(r.thoughts.length, 3)
  assert.match(r.time_complexity, /^O\(n\)/)
  assert.match(r.space_complexity, /^O\(n\)/)
  assert.equal(parseProblem("no heading here"), "")
  assert.equal(parseProblem("**Problem statement:** Reverse a *linked* list.\n\nThoughts:\n- x"), "Reverse a linked list.")
})

test("streaming: each part shows up as soon as it starts, nothing is made up", () => {
  const at = (s) => parsePartialSolve(ANSWER.slice(0, ANSWER.indexOf(s) + s.length))
  let p = at("add up to")
  assert.equal(p.problem_statement, "", "the problem isn't shown until it's complete")
  assert.equal(p.code, "")
  assert.deepEqual(p.thoughts, [])
  p = at("Thoughts:")
  assert.match(p.problem_statement, /10\^4\.$/)
  p = at("already in the map.")
  assert.equal(p.thoughts.length, 2)
  assert.equal(p.code, "")
  p = at("seen = {}")
  assert.equal(p.code, "def two_sum(nums, target):\n    seen = {}")
  assert.equal(p.thoughts.length, 3, "code isn't read as thoughts")
  assert.equal(p.time_complexity, "")
  p = parsePartialSolve(ANSWER.slice(0, ANSWER.indexOf(F, ANSWER.indexOf("seen[x]")) + 2))
  assert.ok(!p.code.endsWith("`"), "a half-written closing fence isn't shown")
  p = at("Time complexity: O(n)")
  assert.match(p.code, /seen\[x\] = i$/)
  assert.equal(p.time_complexity, "O(n)")
  assert.equal(p.space_complexity, "")
  p = parsePartialSolve(ANSWER)
  assert.match(p.space_complexity, /^O\(n\) because/)
})

test("images: big screens are scaled down, normal ones are left alone", () => {
  assert.deepEqual(scaledSize(3840, 2160), { width: 1920, height: 1080 })
  assert.deepEqual(scaledSize(2560, 1440), { width: 1920, height: 1080 })
  assert.equal(scaledSize(1920, 1080), null)
  assert.equal(scaledSize(1366, 768), null)
  assert.deepEqual(scaledSize(1440, 2560), { width: 1080, height: 1920 }, "portrait screens too")
  assert.equal(scaledSize(0, 0), null)
})

test("Gemini stream: events split anywhere, thought parts skipped, errors surfaced", () => {
  const events = [
    { candidates: [{ content: { parts: [{ text: "thinking...", thought: true }] } }] },
    { candidates: [{ content: { parts: [{ text: "Problem: " }] } }] },
    { candidates: [{ content: { parts: [{ text: "sum two" }, { text: " numbers." }] } }], usageMetadata: { promptTokenCount: 5 } },
  ]
  const wire = events.map((e) => `data: ${JSON.stringify(e)}\r\n\r\n`).join("")
  const reader = new SseReader()
  let text = ""
  for (let i = 0; i < wire.length; i += 5) for (const ev of reader.push(wire.slice(i, i + 5))) text += geminiEventText(ev)
  for (const ev of reader.end()) text += geminiEventText(ev)
  assert.equal(text, "Problem: sum two numbers.")
  assert.deepEqual(new SseReader().push("event: x\ndata: [DONE]\n: comment\ndata: {bad json\n"), [])
  assert.equal(geminiEventError({ error: { message: "quota" } }), "quota")
  assert.equal(geminiEventError({ candidates: [] }), null)
  assert.equal(geminiEventText({}), "")
})

test("timing line: screenshot, answer, first words, model; a hint when Gemini didn't stream", () => {
  assert.equal(
    timingLine({ captureMs: 320, aiMs: 6400, firstTextMs: 1200, provider: "gemini", model: "gemini-3.8-flash", streamed: true }),
    "screenshot 0.3 s · answer 6.4 s (first words after 1.2 s) · Gemini · gemini-3.8-flash"
  )
  assert.match(timingLine({ aiMs: 27000, provider: "gemini", model: "gemini-3.8-flash", streamed: false }), /answer 27\.0 s · .* not streamed: redeploy the server/)
  assert.equal(timingLine({ aiMs: 9000, provider: "openai", model: "gpt-5.6-terra", streamed: false }), "answer 9.0 s · OpenAI · gpt-5.6-terra")
  assert.equal(timingLine(null), "")
})

await run("screenshot solving")
