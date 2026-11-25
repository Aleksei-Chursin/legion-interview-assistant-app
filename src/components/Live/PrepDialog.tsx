// Prep packs: resume + job description → story bank, likely questions and gaps.
import React from "react"
import type { PrepPack, PrepStory, PrepSummary } from "../../types/legion"
import { Sheet, Spinner, formatWhen } from "./liveFormat"

type View = { kind: "list" } | { kind: "new" } | { kind: "pack"; id: string }

const field = "w-full rounded border border-white/10 bg-black/50 p-2 text-xs text-white placeholder:text-white/35 focus:border-white/30 focus:outline-none"
const button = "rounded px-2 py-1 text-[11px] hover:bg-white/10"
const primary = "rounded bg-white px-3 py-1 text-[11px] font-medium text-black hover:bg-white/90 disabled:opacity-40"

const kb = (n: number) => (n > 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`)

export function PrepDialog({ onClose }: { onClose: () => void }) {
  const api = window.electronAPI
  const [view, setView] = React.useState<View>({ kind: "list" })
  const [packs, setPacks] = React.useState<PrepSummary[]>([])
  const [active, setActive] = React.useState("")
  const [error, setError] = React.useState<string | null>(null)

  const refresh = React.useCallback(async () => {
    const r = await api.prepList()
    setPacks(r.packs)
    setActive(r.active)
  }, [api])

  React.useEffect(() => {
    void refresh()
  }, [refresh])

  const use = async (id: string) => {
    const r = await api.prepSetActive(id)
    setActive(r.active)
  }

  const remove = async (p: PrepSummary) => {
    if (!window.confirm(`Delete the prep pack "${p.name}"? This can't be undone.`)) return
    await api.prepDelete(p.id)
    await refresh()
    setView({ kind: "list" })
  }

  return (
    <Sheet title="Prep packs" onClose={onClose}>
      {error && (
        <div role="alert" className="mb-2 rounded border border-red-400/30 bg-red-500/10 p-2 text-red-200">
          {error}
        </div>
      )}
      {view.kind === "list" && (
        <div className="space-y-2">
          <p className="text-white/60">
            Add your resume and the job description before an interview. Live answers then use your real stories and the job's
            words. Everything stays encrypted on this computer.
          </p>
          {packs.length === 0 ? (
            <div className="rounded border border-dashed border-white/15 p-3 text-center text-white/50">No prep packs yet.</div>
          ) : (
            <ul className="divide-y divide-white/5 rounded border border-white/10" data-testid="prep-list">
              {packs.map((p) => (
                <li key={p.id} className="flex items-center gap-2 px-2 py-1.5">
                  <label className="flex flex-1 cursor-pointer items-center gap-2">
                    <input type="radio" name="active-pack" checked={active === p.id} onChange={() => void use(p.id)} aria-label={`Use ${p.name} in live answers`} />
                    <span className="font-medium text-white/90">{p.name}</span>
                    <span className="text-white/40">
                      {p.stories} stories · {formatWhen(p.updatedAt)}
                    </span>
                  </label>
                  <button type="button" className={button} onClick={() => setView({ kind: "pack", id: p.id })}>
                    Open
                  </button>
                  <button type="button" className={`${button} text-red-300`} onClick={() => void remove(p)} aria-label={`Delete ${p.name}`}>
                    Delete
                  </button>
                </li>
              ))}
              <li className="px-2 py-1.5">
                <label className="flex cursor-pointer items-center gap-2 text-white/60">
                  <input type="radio" name="active-pack" checked={!active} onChange={() => void use("")} />
                  Don't use a prep pack
                </label>
              </li>
            </ul>
          )}
          <button type="button" className={primary} onClick={() => setView({ kind: "new" })}>
            + New prep pack
          </button>
        </div>
      )}
      {view.kind === "new" && (
        <NewPack
          onCancel={() => setView({ kind: "list" })}
          onError={setError}
          onCreated={async (pack) => {
            setError(null)
            await api.prepSetActive(pack.id)
            await refresh()
            setView({ kind: "pack", id: pack.id })
          }}
        />
      )}
      {view.kind === "pack" && <PackView id={view.id} onBack={() => setView({ kind: "list" })} onError={setError} onSaved={refresh} />}
    </Sheet>
  )
}

function NewPack({ onCancel, onCreated, onError }: { onCancel: () => void; onCreated: (p: PrepPack) => void; onError: (m: string | null) => void }) {
  const api = window.electronAPI
  const [name, setName] = React.useState("")
  const [job, setJob] = React.useState("")
  const [notes, setNotes] = React.useState("")
  const [resume, setResume] = React.useState("")
  const [files, setFiles] = React.useState<{ name: string; size: number; path: string }[]>([])
  const [busy, setBusy] = React.useState(false)

  const pick = async () => {
    const r = await api.prepPickFiles()
    if (r.ok) setFiles((f) => [...f, ...r.files].slice(0, 3))
  }

  const create = async () => {
    onError(null)
    setBusy(true)
    try {
      const all: { name: string; path?: string; text?: string }[] = files.map((f) => ({ name: f.name, path: f.path }))
      if (resume.trim()) all.push({ name: "resume.txt", text: resume })
      const r = await api.prepCreate({ name: name || "Interview", job, notes, files: all.slice(0, 3) })
      if (r.ok) onCreated(r.pack)
      else onError(r.error)
    } finally {
      setBusy(false)
    }
  }

  const ready = (files.length > 0 || resume.trim() || job.trim()) && !busy
  return (
    <div className="space-y-2" data-testid="prep-new">
      <input className={field} value={name} onChange={(e) => setName(e.target.value)} placeholder="Name, e.g. Acme – Senior Backend" aria-label="Pack name" maxLength={80} />
      <div>
        <div className="mb-1 flex items-center gap-2 text-white/70">
          Resume and other documents <span className="text-white/40">(PDF, Word or text, up to 3 files, 10 MB each)</span>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {files.map((f, i) => (
            <span key={i} className="flex items-center gap-1 rounded bg-white/10 px-2 py-0.5">
              {f.name} <span className="text-white/40">{kb(f.size)}</span>
              <button type="button" aria-label={`Remove ${f.name}`} className="text-white/50 hover:text-white" onClick={() => setFiles((x) => x.filter((_, j) => j !== i))}>
                ✕
              </button>
            </span>
          ))}
          {files.length < 3 && (
            <button type="button" className={`${button} border border-white/15`} onClick={() => void pick()}>
              Choose files...
            </button>
          )}
        </div>
        <textarea className={`${field} mt-1.5`} rows={2} value={resume} onChange={(e) => setResume(e.target.value)} placeholder="...or paste your resume text here" aria-label="Resume text" />
      </div>
      <textarea className={field} rows={4} value={job} onChange={(e) => setJob(e.target.value)} placeholder="Paste the job description" aria-label="Job description" />
      <textarea className={field} rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Notes (optional): people you'll meet, things to mention" aria-label="Notes" />
      <div className="flex items-center gap-2">
        <button type="button" className={primary} disabled={!ready} onClick={() => void create()}>
          {busy ? "Reading your documents..." : "Create prep pack"}
        </button>
        {busy && (
          <span className="flex items-center gap-1.5 text-white/50">
            <Spinner /> This takes up to a minute.
          </span>
        )}
        <button type="button" className={`${button} ml-auto text-white/60`} onClick={onCancel} disabled={busy}>
          Cancel
        </button>
      </div>
    </div>
  )
}

const STORY_FIELDS: { key: keyof PrepStory; label: string; rows: number }[] = [
  { key: "situation", label: "Situation", rows: 2 },
  { key: "task", label: "Task", rows: 1 },
  { key: "action", label: "Action", rows: 2 },
  { key: "result", label: "Result", rows: 1 },
]

function PackView({ id, onBack, onError, onSaved }: { id: string; onBack: () => void; onError: (m: string | null) => void; onSaved: () => void }) {
  const api = window.electronAPI
  const [pack, setPack] = React.useState<PrepPack | null>(null)
  const [stories, setStories] = React.useState<PrepStory[]>([])
  const [open, setOpen] = React.useState<string | null>(null)
  const [dirty, setDirty] = React.useState(false)
  const [saved, setSaved] = React.useState(false)

  React.useEffect(() => {
    void api.prepGet(id).then((r) => {
      if (r.ok) {
        setPack(r.pack)
        setStories(r.pack.stories)
      } else onError(r.error)
    })
  }, [api, id, onError])

  if (!pack) return <Spinner />

  const edit = (sid: string, key: keyof PrepStory, value: string) => {
    setStories((s) => s.map((x) => (x.id === sid ? { ...x, [key]: value } : x)))
    setDirty(true)
    setSaved(false)
  }

  const save = async () => {
    const r = await api.prepUpdate(id, { stories })
    if (r.ok) {
      setPack(r.pack)
      setDirty(false)
      setSaved(true)
      onSaved()
    } else onError(r.error)
  }

  const addStory = () => {
    const sid = `s${Date.now().toString(36)}`
    setStories((s) => [...s, { id: sid, title: "New story", competency: "", situation: "", task: "", action: "", result: "" }])
    setOpen(sid)
    setDirty(true)
  }

  return (
    <div className="space-y-3" data-testid="prep-pack">
      <div className="flex items-center gap-2">
        <button type="button" className={button} onClick={onBack}>
          ← All packs
        </button>
        <span className="font-semibold">{pack.name}</span>
        <span className="text-white/40">{pack.files.map((f) => f.name).join(", ")}</span>
      </div>

      {pack.likelyQuestions.length > 0 && (
        <div>
          <div className="mb-1 font-medium text-white/80">Questions they'll likely ask</div>
          <ul className="space-y-0.5 text-white/80" data-testid="likely-questions">
            {pack.likelyQuestions.map((q, i) => (
              <li key={i}>• {q}</li>
            ))}
          </ul>
        </div>
      )}

      {pack.gaps.length > 0 && (
        <div>
          <div className="mb-1 font-medium text-white/80">Gaps to prepare for</div>
          <ul className="space-y-0.5 text-amber-200/90">
            {pack.gaps.map((g, i) => (
              <li key={i}>• {g}</li>
            ))}
          </ul>
        </div>
      )}

      <div>
        <div className="mb-1 flex items-center gap-2">
          <span className="font-medium text-white/80">Your stories ({stories.length})</span>
          <span className="text-white/40">Check them: live answers only use what's here and in your resume.</span>
        </div>
        <ul className="space-y-1" data-testid="stories">
          {stories.map((s) => (
            <li key={s.id} className="rounded border border-white/10">
              <button type="button" className="flex w-full items-center gap-2 px-2 py-1 text-left hover:bg-white/5" onClick={() => setOpen(open === s.id ? null : s.id)} aria-expanded={open === s.id}>
                <span className="text-white/90">{s.title}</span>
                {s.competency && <span className="rounded bg-white/10 px-1.5 text-[10px] text-white/60">{s.competency}</span>}
                <span className="ml-auto text-white/40">{open === s.id ? "▾" : "▸"}</span>
              </button>
              {open === s.id && (
                <div className="space-y-1.5 border-t border-white/10 p-2">
                  <div className="flex gap-1.5">
                    <input className={field} value={s.title} onChange={(e) => edit(s.id, "title", e.target.value)} aria-label="Story title" />
                    <input className={`${field} w-40`} value={s.competency} onChange={(e) => edit(s.id, "competency", e.target.value)} placeholder="Skill it shows" aria-label="Skill" />
                  </div>
                  {STORY_FIELDS.map((f) => (
                    <label key={f.key} className="block">
                      <span className="text-white/50">{f.label}</span>
                      <textarea className={field} rows={f.rows} value={s[f.key]} onChange={(e) => edit(s.id, f.key, e.target.value)} aria-label={`${s.title}: ${f.label}`} />
                    </label>
                  ))}
                  <button type="button" className={`${button} text-red-300`} onClick={() => { setStories((x) => x.filter((y) => y.id !== s.id)); setDirty(true) }}>
                    Remove story
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
        <div className="mt-1.5 flex items-center gap-2">
          <button type="button" className={`${button} border border-white/15`} onClick={addStory} disabled={stories.length >= 20}>
            + Add a story
          </button>
          <button type="button" className={primary} onClick={() => void save()} disabled={!dirty}>
            Save changes
          </button>
          {saved && <span className="text-green-300">Saved</span>}
        </div>
      </div>
    </div>
  )
}
