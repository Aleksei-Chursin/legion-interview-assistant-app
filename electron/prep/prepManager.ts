// Prep packs: resume + job description + notes → story bank, likely questions, gaps.
// Stored encrypted on the member's computer; only the relevant pieces go into live answers.
import { extractDocxText } from "./docx"
import { Bm25, chunkText, excerpt } from "./search"
import type { EncryptedStore } from "../secureStore"

export interface PrepStory {
  id: string
  title: string
  competency: string
  situation: string
  task: string
  action: string
  result: string
}

export interface PrepPack {
  id: string
  name: string
  createdAt: number
  updatedAt: number
  files: { name: string; kind: "pdf" | "docx" | "text" }[]
  job: string
  notes: string
  resumeText: string
  stories: PrepStory[]
  likelyQuestions: string[]
  gaps: string[]
}

export interface PrepSummary {
  id: string
  name: string
  updatedAt: number
  stories: number
}

export interface PrepFileInput {
  name: string
  data: Uint8Array | ArrayBuffer
}

export const MAX_FILE_BYTES = 10 * 1024 * 1024
export const MAX_FILES = 3

type PrepResult = {
  resume_text: string
  stories: Omit<PrepStory, "id">[]
  likely_questions: string[]
  gaps: string[]
}

export interface PrepDeps {
  /** Calls /v1/live/assist with action "prep" and returns its result. */
  assist: (body: Record<string, unknown>) => Promise<{ result: PrepResult }>
  now?: () => number
  newId?: () => string
}

const bytes = (d: Uint8Array | ArrayBuffer) => (d instanceof Uint8Array ? d : new Uint8Array(d))

export function kindOf(name: string, data: Uint8Array): "pdf" | "docx" | "text" | null {
  const head = String.fromCharCode(...data.subarray(0, 5))
  if (head.startsWith("%PDF")) return "pdf"
  if (head.startsWith("PK") && /\.docx$/i.test(name)) return "docx"
  if (/\.(txt|md|markdown)$/i.test(name)) return "text"
  return null
}

export function storyText(s: Omit<PrepStory, "id">): string {
  return `STAR story: ${s.title} (${s.competency})\nSituation: ${s.situation}\nTask: ${s.task}\nAction: ${s.action}\nResult: ${s.result}`
}

export function packChunks(p: PrepPack): string[] {
  return [
    ...chunkText(p.resumeText).map((c) => `Resume: ${c}`),
    ...chunkText(p.job).map((c) => `Job description: ${c}`),
    ...chunkText(p.notes).map((c) => `My notes: ${c}`),
    ...p.stories.map(storyText)
  ]
}

const INDEX_ID = "packs-index"

export class PrepManager {
  private indexCache = new Map<string, { updatedAt: number; bm: Bm25 }>()
  private readonly now: () => number
  private readonly newId: () => string

  constructor(private readonly store: EncryptedStore, private readonly deps: PrepDeps) {
    this.now = deps.now || Date.now
    this.newId = deps.newId || (() => `p${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`)
  }

  list(): PrepSummary[] {
    return (this.store.read<PrepSummary[]>(INDEX_ID) || []).sort((a, b) => b.updatedAt - a.updatedAt)
  }

  get(id: string): PrepPack | null {
    return this.store.read<PrepPack>(id)
  }

  private save(p: PrepPack): void {
    this.store.write(p.id, p)
    const index = this.list().filter((s) => s.id !== p.id)
    index.push({ id: p.id, name: p.name, updatedAt: p.updatedAt, stories: p.stories.length })
    this.store.write(INDEX_ID, index)
    this.indexCache.delete(p.id)
  }

  async create(input: { name: string; files: PrepFileInput[]; job: string; notes: string }): Promise<PrepPack> {
    const name = input.name.trim().slice(0, 80) || "Interview"
    if (input.files.length > MAX_FILES) throw new Error(`Add at most ${MAX_FILES} files.`)
    if (!input.files.length && !input.job.trim()) throw new Error("Add your resume or the job description first.")
    const sent: Record<string, unknown>[] = []
    const kinds: PrepPack["files"] = []
    const localTexts: string[] = []
    for (const f of input.files) {
      const data = bytes(f.data)
      if (data.byteLength > MAX_FILE_BYTES) throw new Error(`"${f.name}" is larger than 10 MB.`)
      const kind = kindOf(f.name, data)
      if (!kind) throw new Error(`"${f.name}": use a PDF, Word (.docx), TXT or Markdown file.`)
      kinds.push({ name: f.name, kind })
      if (kind === "pdf") {
        sent.push({ name: f.name, media_type: "application/pdf", data: Buffer.from(data).toString("base64") })
      } else {
        const text = kind === "docx" ? await extractDocxText(data) : new TextDecoder().decode(data)
        if (!text.trim()) throw new Error(`"${f.name}" has no text in it.`)
        localTexts.push(text)
        sent.push({ name: f.name, media_type: "text/plain", text: text.slice(0, 60000) })
      }
    }
    const { result } = await this.deps.assist({
      action: "prep",
      files: sent,
      job: input.job.trim(),
      notes: input.notes.trim()
    })
    const t = this.now()
    const pack: PrepPack = {
      id: this.newId(),
      name,
      createdAt: t,
      updatedAt: t,
      files: kinds,
      job: input.job.trim(),
      notes: input.notes.trim(),
      resumeText: (result.resume_text || "").trim() || localTexts.join("\n\n"),
      stories: (result.stories || []).map((s, i) => ({ ...s, id: `s${i + 1}` })),
      likelyQuestions: result.likely_questions || [],
      gaps: result.gaps || []
    }
    this.save(pack)
    return pack
  }

  update(id: string, patch: Partial<Pick<PrepPack, "name" | "job" | "notes" | "stories">>): PrepPack {
    const p = this.get(id)
    if (!p) throw new Error("That prep pack no longer exists.")
    const next: PrepPack = {
      ...p,
      ...(patch.name !== undefined ? { name: patch.name.trim().slice(0, 80) || p.name } : {}),
      ...(patch.job !== undefined ? { job: patch.job } : {}),
      ...(patch.notes !== undefined ? { notes: patch.notes } : {}),
      ...(patch.stories !== undefined ? { stories: patch.stories.slice(0, 20) } : {}),
      updatedAt: this.now()
    }
    this.save(next)
    return next
  }

  delete(id: string): void {
    this.store.delete(id)
    this.store.write(INDEX_ID, this.list().filter((s) => s.id !== id))
    this.indexCache.delete(id)
  }

  /** The pieces of a pack most relevant to what's being discussed (for live answers). */
  excerptFor(id: string, query: string, maxChars = 4000): string {
    const p = this.get(id)
    if (!p) return ""
    let cached = this.indexCache.get(id)
    if (!cached || cached.updatedAt !== p.updatedAt) {
      cached = { updatedAt: p.updatedAt, bm: new Bm25(packChunks(p)) }
      this.indexCache.set(id, cached)
    }
    return excerpt(cached.bm, query, 3, maxChars)
  }

  /** Short summary of a pack for the debrief and follow-ups (job + top stories). */
  summaryFor(id: string, maxChars = 4000): string {
    const p = this.get(id)
    if (!p) return ""
    const parts = [p.job ? `Job description: ${p.job}` : "", ...p.stories.slice(0, 4).map(storyText)].filter(Boolean)
    return parts.join("\n---\n").slice(0, maxChars)
  }
}
