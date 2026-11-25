// Prep packs: Word files, search, the pack manager, and encrypted storage.
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { createRequire } from "node:module"
import { assert, load, run, test } from "../helpers.mjs"

const require = createRequire(import.meta.url)
const JSZip = require("jszip")
const { decodeXml, documentXmlToText, extractDocxText } = load("electron/prep/docx")
const { chunkText, tokenize, Bm25, excerpt } = load("electron/prep/search")
const { PrepManager, kindOf, packChunks, storyText, MAX_FILE_BYTES } = load("electron/prep/prepManager")
const { EncryptedStore, safeStorageCipher } = load("electron/secureStore")

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "legion-prep-"))

// A reversible fake cipher, so tests can see that files are not plain text.
const fakeCipher = (available = true) => ({
  available: () => available,
  encrypt: (s) => Buffer.from(Buffer.from(s, "utf8").map((b) => b ^ 0x5a)),
  decrypt: (b) => Buffer.from(b.map((x) => x ^ 0x5a)).toString("utf8"),
})

const para = (text) => `<w:p><w:r><w:t xml:space="preserve">${text}</w:t></w:r></w:p>`
const DOC_XML =
  `<?xml version="1.0"?><w:document xmlns:w="x"><w:body>` +
  para("Jane Doe — Senior Backend Engineer") +
  `<w:p><w:r><w:t>Skills:</w:t></w:r><w:r><w:tab/><w:t>Go, Kafka &amp; Postgres</w:t></w:r></w:p>` +
  `<w:p><w:r><w:t>Line one</w:t><w:br/><w:t>Line two</w:t></w:r></w:p>` +
  `<w:tbl><w:tr><w:tc>${para("2021–2024")}</w:tc><w:tc>${para("Acme &lt;Payments&gt;")}${para("Led migration")}</w:tc></w:tr>` +
  `<w:tr><w:tc>${para("2018")}</w:tc><w:tc>${para("Startup")}</w:tc></w:tr></w:tbl>` +
  para("Привет, мир &#x1F680; &#169;") +
  `</w:body></w:document>`

async function makeDocx(xml = DOC_XML) {
  const zip = new JSZip()
  zip.file("[Content_Types].xml", "<Types/>")
  zip.file("word/document.xml", xml)
  return new Uint8Array(await zip.generateAsync({ type: "uint8array" }))
}

// ---------------------------------------------------------------- docx

test("docx: XML entities decode (named, decimal, hex, unknown kept)", () => {
  assert.equal(decodeXml("a &amp; b &lt;c&gt; &quot;d&quot; &apos;e&apos; &#65;&#x42; &nbsp;"), `a & b <c> "d" 'e' AB &nbsp;`)
})

test("docx: paragraphs, tabs, breaks and table rows become readable text", () => {
  const text = documentXmlToText(DOC_XML)
  assert.equal(
    text,
    [
      "Jane Doe — Senior Backend Engineer",
      "Skills:\tGo, Kafka & Postgres",
      "Line one\nLine two",
      "2021–2024 | Acme <Payments> Led migration",
      "2018 | Startup",
      "Привет, мир 🚀 ©",
    ].join("\n")
  )
})

test("docx: real zip file round trip; not-a-docx and empty docs give clear errors", async () => {
  assert.match(await extractDocxText(await makeDocx()), /Kafka & Postgres/)
  await assert.rejects(extractDocxText(new TextEncoder().encode("not a zip")), /doesn't look like a Word/)
  const zip = new JSZip()
  zip.file("other.xml", "<x/>")
  await assert.rejects(extractDocxText(await zip.generateAsync({ type: "uint8array" })), /no document text/)
})

// ---------------------------------------------------------------- search

test("search: chunks respect the size limit and keep every word", () => {
  const text = [
    "# Experience",
    "Built a payments platform in Go. ".repeat(40),
    "SKILLS\nGo, Kafka, Postgres",
    "x".repeat(1500),
  ].join("\n\n")
  const chunks = chunkText(text, 300)
  assert.ok(chunks.every((c) => c.length <= 300), "no chunk over the limit")
  const words = (s) => s.replace(/\s+/g, "")
  assert.equal(words(chunks.join("")), words(text), "nothing lost")
  assert.deepEqual(chunkText("short one\n\nshort two", 600), ["short one\n\nshort two"], "small blocks are merged")
})

test("search: tokenizer drops stop words (EN + RU) and keeps tech terms", () => {
  assert.deepEqual(tokenize("I have used C++ and C# with Node.js, and it was great."), ["used", "c++", "c#", "node.js", "great"])
  assert.deepEqual(tokenize("Я работал с Kafka и Postgres"), ["работал", "kafka", "postgres"])
})

test("search: BM25 ranks the chunk about the asked topic first", () => {
  const index = new Bm25([
    "Resume: Led the migration from MySQL to Postgres, cut query latency by 40%.",
    "Resume: Mentored three junior engineers and ran the hiring loop.",
    "STAR story: Conflict with product manager about the release date.",
    "Job description: We use Kafka for event streaming and Postgres for storage.",
  ])
  const hits = index.search("Tell me about a conflict with a product manager", 3)
  assert.equal(hits[0].index, 2)
  assert.deepEqual(index.search("the and of", 3), [], "only stop words → nothing")
  assert.deepEqual(index.search("kubernetes", 3), [], "no shared word → nothing")
  const ex = excerpt(index, "postgres migration latency", 2, 4000)
  assert.ok(ex.startsWith("Resume: Led the migration"))
  assert.ok(ex.includes("\n---\n"))
  assert.equal(excerpt(index, "postgres", 3, 20), "", "respects the size limit")
})

// ---------------------------------------------------------------- secure store

test("secure store: encrypted files are not readable as text; round trip works", () => {
  const dir = tmp()
  const s = new EncryptedStore(dir, fakeCipher(true))
  s.write("pack1", { secret: "my salary is 100k" })
  const raw = fs.readFileSync(path.join(dir, "pack1.bin"))
  assert.equal(raw.subarray(0, 4).toString(), "LGE1")
  assert.ok(!raw.toString("utf8").includes("salary"), "plain text not on disk")
  assert.deepEqual(s.read("pack1"), { secret: "my salary is 100k" })
  if (process.platform !== "win32") assert.equal(fs.statSync(path.join(dir, "pack1.bin")).mode & 0o777, 0o600)
  assert.deepEqual(s.ids(), ["pack1"])
  assert.ok(!fs.existsSync(path.join(dir, "pack1.bin.tmp")), "no temp file left")
  s.delete("pack1")
  s.delete("pack1")
  assert.equal(s.read("pack1"), null)
})

test("secure store: works without system encryption, and survives a switch either way", () => {
  const dir = tmp()
  new EncryptedStore(dir, fakeCipher(false)).write("a", [1, 2])
  assert.equal(fs.readFileSync(path.join(dir, "a.bin")).subarray(0, 4).toString(), "LGP1")
  assert.deepEqual(new EncryptedStore(dir, fakeCipher(true)).read("a"), [1, 2], "old plain files still open")
  assert.equal(new EncryptedStore(dir, fakeCipher(false)).encrypted, false)
})

test("secure store: bad ids are refused, broken files read as missing", () => {
  const dir = tmp()
  const s = new EncryptedStore(dir, fakeCipher(true))
  assert.throws(() => s.write("../evil", {}), /bad id/)
  assert.equal(s.read("../../etc/passwd"), null)
  fs.writeFileSync(path.join(dir, "junk.bin"), "garbage")
  fs.writeFileSync(path.join(dir, "trunc.bin"), Buffer.concat([Buffer.from("LGP1"), Buffer.from("{oops")]))
  const quiet = console.warn
  console.warn = () => {}
  try {
    assert.equal(s.read("junk"), null)
    assert.equal(s.read("trunc"), null)
  } finally {
    console.warn = quiet
  }
})

test("secure store: wraps Electron's safeStorage", () => {
  const cipher = safeStorageCipher({ isEncryptionAvailable: () => true, encryptString: (s) => Buffer.from(`E:${s}`), decryptString: (b) => b.toString().slice(2) })
  assert.equal(cipher.available(), true)
  assert.equal(cipher.decrypt(cipher.encrypt("hi")), "hi")
})

// ---------------------------------------------------------------- prep manager

const PREP_RESULT = {
  resume_text: "Jane Doe. Senior backend engineer. Led the Postgres migration at Acme. Mentored juniors.",
  stories: [
    { title: "Postgres migration", competency: "Ownership", situation: "Slow MySQL", task: "Migrate", action: "Dual writes", result: "40% faster" },
    { title: "Release conflict", competency: "Conflict", situation: "PM wanted to ship early", task: "Agree a date", action: "Showed risk data", result: "Shipped a week later, no incidents" },
  ],
  likely_questions: ["Tell me about a migration you led."],
  gaps: ["No Kubernetes experience"],
}

function manager(dir = tmp(), result = PREP_RESULT) {
  const calls = []
  let n = 0
  const m = new PrepManager(new EncryptedStore(dir, fakeCipher(true)), {
    assist: async (body) => {
      calls.push(body)
      return { result }
    },
    now: () => 1700000000000 + n * 1000,
    newId: () => `p${++n}`,
  })
  return { m, calls, dir }
}

const enc = (s) => new TextEncoder().encode(s)

test("prep: file kinds are detected by content, not just the name", () => {
  assert.equal(kindOf("cv.pdf", enc("%PDF-1.7 ...")), "pdf")
  assert.equal(kindOf("resume.PDF.txt", enc("%PDF-1.4")), "pdf")
  assert.equal(kindOf("cv.docx", enc("PK\u0003\u0004...")), "docx")
  assert.equal(kindOf("cv.zip", enc("PK\u0003\u0004")), null)
  assert.equal(kindOf("notes.md", enc("# hi")), "text")
  assert.equal(kindOf("photo.png", enc("\u0089PNG")), null)
})

test("prep: creating a pack sends PDFs as files and Word/text as extracted text", async () => {
  const { m, calls } = manager()
  const pack = await m.create({
    name: "  Acme backend  ",
    job: " Acme is hiring a Go engineer. ",
    notes: "Ask about on-call",
    files: [
      { name: "cv.pdf", data: enc("%PDF-1.7 fake") },
      { name: "cv.docx", data: await makeDocx() },
      { name: "extra.txt", data: enc("Side project: a Rust CLI").buffer },
    ],
  })
  assert.equal(calls.length, 1)
  const body = calls[0]
  assert.equal(body.action, "prep")
  assert.equal(body.job, "Acme is hiring a Go engineer.")
  assert.deepEqual(body.files[0], { name: "cv.pdf", media_type: "application/pdf", data: Buffer.from("%PDF-1.7 fake").toString("base64") })
  assert.equal(body.files[1].media_type, "text/plain")
  assert.match(body.files[1].text, /Kafka & Postgres/)
  assert.equal(body.files[2].text, "Side project: a Rust CLI")
  assert.equal(pack.name, "Acme backend")
  assert.deepEqual(pack.files.map((f) => f.kind), ["pdf", "docx", "text"])
  assert.deepEqual(pack.stories.map((s) => s.id), ["s1", "s2"])
  assert.deepEqual(m.list(), [{ id: "p1", name: "Acme backend", updatedAt: pack.updatedAt, stories: 2 }])
  assert.deepEqual(m.get("p1"), pack)
})

test("prep: limits and bad files are refused before anything is sent", async () => {
  const { m, calls } = manager()
  const file = (name, s = "x") => ({ name, data: enc(s) })
  await assert.rejects(m.create({ name: "x", job: "", notes: "", files: [] }), /resume or the job description/)
  await assert.rejects(m.create({ name: "x", job: "j", notes: "", files: [file("a.txt"), file("b.txt"), file("c.txt"), file("d.txt")] }), /at most 3/)
  await assert.rejects(m.create({ name: "x", job: "j", notes: "", files: [file("a.png", "PNG")] }), /use a PDF, Word/)
  await assert.rejects(m.create({ name: "x", job: "j", notes: "", files: [file("a.txt", "   ")] }), /no text/)
  await assert.rejects(m.create({ name: "x", job: "j", notes: "", files: [{ name: "big.txt", data: new Uint8Array(MAX_FILE_BYTES + 1) }] }), /larger than 10 MB/)
  assert.equal(calls.length, 0)
})

test("prep: model output missing pieces still gives a usable pack (local text kept)", async () => {
  const { m } = manager(tmp(), { resume_text: "", stories: [], likely_questions: [], gaps: [] })
  const pack = await m.create({ name: "", job: "", notes: "", files: [{ name: "cv.txt", data: enc("Local resume text") }] })
  assert.equal(pack.name, "Interview")
  assert.equal(pack.resumeText, "Local resume text")
})

test("prep: excerpt finds the matching story; summary has job + top stories", async () => {
  const { m } = manager()
  const pack = await m.create({ name: "Acme", job: "Acme uses Kafka and Postgres.", notes: "", files: [] })
  const ex = m.excerptFor(pack.id, "Tell me about a conflict with your product manager")
  assert.match(ex.split("\n---\n")[0], /Release conflict/)
  assert.equal(m.excerptFor("nope", "x"), "")
  const summary = m.summaryFor(pack.id)
  assert.ok(summary.startsWith("Job description: Acme uses Kafka"))
  assert.match(summary, /STAR story: Postgres migration \(Ownership\)/)
  assert.equal(m.summaryFor(pack.id, 30).length, 30)
  assert.ok(packChunks(pack).some((c) => c.startsWith("Resume: ")))
  assert.equal(storyText(pack.stories[0]).split("\n").length, 5)
})

test("prep: editing stories refreshes the search index; delete removes everything", async () => {
  const { m, dir } = manager()
  const pack = await m.create({ name: "Acme", job: "Go role", notes: "", files: [] })
  assert.equal(m.excerptFor(pack.id, "kubernetes outage"), "")
  const updated = m.update(pack.id, {
    name: "  ",
    stories: [...pack.stories, { id: "s3", title: "Kubernetes outage", competency: "Incident", situation: "Cluster down", task: "Restore", action: "Rolled back", result: "30 min" }],
  })
  assert.equal(updated.name, "Acme", "blank name keeps the old one")
  assert.ok(updated.updatedAt > pack.updatedAt)
  assert.match(m.excerptFor(pack.id, "kubernetes outage"), /Kubernetes outage/)
  assert.equal(m.list()[0].stories, 3)
  assert.throws(() => m.update("missing", { name: "x" }), /no longer exists/)
  m.delete(pack.id)
  assert.equal(m.get(pack.id), null)
  assert.deepEqual(m.list(), [])
  assert.deepEqual(fs.readdirSync(dir).sort(), ["packs-index.bin"])
})

await run("prep packs")
