// Runs every app test file (each in its own process) and fails if any test fails.
//   npm test        (builds test-dist first)
import { fileURLToPath } from "node:url"
import { spawnSync } from "node:child_process"
import fs from "node:fs"
import path from "node:path"

const root = path.dirname(fileURLToPath(import.meta.url))
const files = [
  path.join(root, "live/run.mjs"),
  ...fs.readdirSync(path.join(root, "unit")).filter((f) => f.endsWith(".test.mjs")).sort().map((f) => path.join(root, "unit", f)),
]
let failed = 0
let passed = 0
for (const file of files) {
  const r = spawnSync(process.execPath, [file], { encoding: "utf8", env: process.env })
  const out = (r.stdout || "") + (r.stderr || "")
  process.stdout.write(out.split("\n").filter((l) => !l.startsWith("Config path:")).join("\n"))
  for (const m of out.matchAll(/(\d+)\/(\d+) passed/g)) {
    passed += Number(m[1])
    failed += Number(m[2]) - Number(m[1])
  }
  if (r.status !== 0 && !/\d+\/\d+ passed/.test(out)) failed++
}
console.log(`\nApp tests: ${passed} passed, ${failed} failed`)
process.exit(failed ? 1 : 0)
