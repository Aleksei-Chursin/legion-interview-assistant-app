// IPC + OS plumbing for live mode, prep packs and interview history.
import { BrowserWindow, desktopCapturer, dialog, ipcMain, session, systemPreferences } from "electron"
import fs from "node:fs"
import { configHelper } from "../ConfigHelper"
import { LiveHelper, PanelKind } from "./liveHelper"
import { LiveSource } from "./transcriptStore"
import type { PrepManager, PrepFileInput, PrepStory } from "../prep/prepManager"
import { MAX_FILE_BYTES, MAX_FILES } from "../prep/prepManager"
import type { SessionStore } from "../sessions/sessionStore"
import { sessionToMarkdown } from "../sessions/markdown"
import { pickRegion } from "./regionPicker"

/**
 * Lets the renderer's getDisplayMedia() capture system audio ("loopback").
 * Windows: works out of the box. macOS 13+: needs Screen & System Audio Recording permission
 * (and NSAudioCaptureUsageDescription, set in package.json). Linux: not supported by Chromium.
 */
export function enableSystemAudioCapture(): void {
  session.defaultSession.setDisplayMediaRequestHandler((_request: any, callback: any) => {
    desktopCapturer
      .getSources({ types: ["screen"], thumbnailSize: { width: 0, height: 0 } })
      .then((sources: any[]) => {
        if (!sources.length) return callback({})
        // "loopback" keeps the call audible; never use "loopbackWithMute" here.
        callback({ video: sources[0], audio: "loopback" })
      })
      .catch((err: unknown) => {
        console.error("getSources failed:", err)
        callback({})
      })
  })
}

const PANEL_KINDS = new Set<PanelKind>(["recap", "followups", "clarify"])

const errorMessage = (err: unknown) => (err instanceof Error ? err.message : String(err))

/** Ids of saved items as the renderer may name them (never the internal index files). */
const itemId = (id: unknown): string => (typeof id === "string" && /^[A-Za-z0-9_-]{1,60}$/.test(id) && !id.endsWith("-index") ? id : "")

const STORY_FIELDS = ["title", "competency", "situation", "task", "action", "result"] as const

/** Stories edited in the renderer, cleaned before they are saved. */
export function cleanStories(raw: unknown): PrepStory[] {
  if (!Array.isArray(raw)) return []
  return raw.slice(0, 20).map((r: any, i) => {
    const story = { id: typeof r?.id === "string" && r.id ? r.id.slice(0, 20) : `s${i + 1}` } as PrepStory
    for (const f of STORY_FIELDS) story[f] = typeof r?.[f] === "string" ? r[f].slice(0, 2000) : ""
    return story
  })
}

export interface LiveIpcDeps {
  live: LiveHelper
  prep: PrepManager | null
  sessions: SessionStore | null
  getMainWindow: () => BrowserWindow | null
}

export function registerLiveIpc({ live, prep, sessions, getMainWindow }: LiveIpcDeps): void {
  ipcMain.handle("live-prepare", async (_event, opts: { mic?: boolean }) => {
    if (process.platform !== "darwin") return { ok: true, platform: process.platform }
    let mic = true
    if (opts?.mic) {
      try {
        mic = await systemPreferences.askForMediaAccess("microphone")
      } catch {
        mic = false
      }
    }
    const screen = systemPreferences.getMediaAccessStatus("screen")
    return { ok: true, platform: process.platform, mic, screen }
  })

  ipcMain.handle("live-start", async (_event, sources: LiveSource[]) => live.start(sources || []))
  ipcMain.handle("live-stop", () => {
    live.stop()
    return { ok: true }
  })
  ipcMain.handle("live-clear", () => {
    live.clear()
    return { ok: true }
  })
  ipcMain.handle("live-answer", () => {
    void live.answerNow({ manual: true })
    return { ok: true }
  })
  ipcMain.handle("live-deep", (_event, extra?: string) => {
    void live.deepAnswer(typeof extra === "string" && extra.trim() ? extra.trim().slice(0, 2000) : undefined, { manual: true })
    return { ok: true }
  })
  ipcMain.handle("live-deep-cancel", () => {
    live.cancelDeep()
    return { ok: true }
  })
  ipcMain.handle("live-action", (_event, kind: PanelKind) => {
    if (!PANEL_KINDS.has(kind)) return { ok: false, error: "Unknown action" }
    void live.runAction(kind)
    return { ok: true }
  })
  ipcMain.handle("live-panel-close", () => {
    live.closePanel()
    return { ok: true }
  })
  ipcMain.handle("live-chat-send", (_event, text: string) => {
    if (typeof text !== "string") return { ok: false }
    void live.chatSend(text.slice(0, 4000))
    return { ok: true }
  })
  ipcMain.handle("live-chat-clear", () => {
    live.chatClear()
    return { ok: true }
  })
  ipcMain.handle("live-feedback", (_event, target: unknown, rating: number) => {
    const r = rating === 1 ? 1 : rating === -1 ? -1 : 0
    if (!r) return { ok: false }
    let t: "answer" | "deep" | "panel" | { chatIndex: number }
    if (target === "answer" || target === "deep" || target === "panel") t = target
    else if (target && typeof target === "object" && Number.isInteger((target as any).chatIndex)) t = { chatIndex: (target as any).chatIndex }
    else return { ok: false }
    void live.feedback(t, r)
    return { ok: true }
  })
  ipcMain.handle("live-set-mode", (_event, id: string) => {
    live.setMode(typeof id === "string" ? id.slice(0, 40) : "auto")
    return { ok: true }
  })
  ipcMain.handle("live-select-region", async () => {
    const region = await pickRegion(getMainWindow())
    if (region) configHelper.updateConfig({ liveRegion: region })
    live.emitNow()
    return { ok: Boolean(region) }
  })
  ipcMain.handle("live-clear-region", () => {
    configHelper.updateConfig({ liveRegion: null })
    live.emitNow()
    return { ok: true }
  })
  ipcMain.handle("live-get-state", () => live.getState())
  ipcMain.handle("live-refresh", async () => {
    await live.refreshAccount()
    return live.getState()
  })

  // Audio chunks are fire-and-forget (about 10 per second per source).
  ipcMain.on("live-audio", (_event, source: LiveSource, data: unknown) => live.pushAudio(source, data))

  // ---------------------------------------------------------------- prep packs

  const noPrep = { ok: false, error: "Prep packs aren't available." }

  ipcMain.handle("prep-list", () => ({ ok: true, packs: prep ? prep.list() : [], active: configHelper.loadConfig().activePrepPack }))
  ipcMain.handle("prep-get", (_event, id: string) => {
    if (!prep) return noPrep
    const pack = itemId(id) ? prep.get(itemId(id)) : null
    return pack ? { ok: true, pack } : { ok: false, error: "Prep pack not found." }
  })
  ipcMain.handle("prep-pick-files", async () => {
    const win = getMainWindow()
    const options = {
      title: "Choose your resume and other documents",
      properties: ["openFile", "multiSelections"] as ("openFile" | "multiSelections")[],
      filters: [{ name: "Documents", extensions: ["pdf", "docx", "txt", "md"] }]
    }
    const result = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options)
    if (result.canceled) return { ok: true, files: [] }
    const files: { name: string; size: number; path: string }[] = []
    for (const p of result.filePaths.slice(0, MAX_FILES)) {
      const stat = fs.statSync(p)
      files.push({ name: p.split(/[\\/]/).pop() || "file", size: stat.size, path: p })
    }
    return { ok: true, files }
  })
  ipcMain.handle(
    "prep-create",
    async (_event, input: { name: string; job: string; notes: string; files: { name: string; path?: string; text?: string }[] }) => {
      if (!prep) return noPrep
      try {
        const files: PrepFileInput[] = []
        for (const f of (input?.files || []).slice(0, MAX_FILES)) {
          if (f.path) {
            const stat = fs.statSync(f.path)
            if (stat.size > MAX_FILE_BYTES) throw new Error(`${f.name} is larger than 10 MB.`)
            files.push({ name: f.name, data: new Uint8Array(fs.readFileSync(f.path)) })
          } else if (typeof f.text === "string") {
            files.push({ name: f.name || "notes.txt", data: new TextEncoder().encode(f.text) })
          }
        }
        const pack = await prep.create({
          name: String(input?.name || "").slice(0, 120),
          job: String(input?.job || "").slice(0, 30000),
          notes: String(input?.notes || "").slice(0, 10000),
          files
        })
        live.emitNow()
        return { ok: true, pack }
      } catch (err) {
        return { ok: false, error: errorMessage(err) }
      }
    }
  )
  ipcMain.handle("prep-update", (_event, id: string, patch: any) => {
    if (!prep) return noPrep
    try {
      if (!itemId(id)) throw new Error("That prep pack no longer exists.")
      const pack = prep.update(itemId(id), {
        name: typeof patch?.name === "string" ? patch.name.slice(0, 120) : undefined,
        job: typeof patch?.job === "string" ? patch.job.slice(0, 30000) : undefined,
        notes: typeof patch?.notes === "string" ? patch.notes.slice(0, 10000) : undefined,
        stories: Array.isArray(patch?.stories) ? cleanStories(patch.stories) : undefined
      })
      live.emitNow()
      return { ok: true, pack }
    } catch (err) {
      return { ok: false, error: errorMessage(err) }
    }
  })
  ipcMain.handle("prep-delete", (_event, id: string) => {
    if (!prep) return noPrep
    if (!itemId(id)) return { ok: false, error: "Prep pack not found." }
    prep.delete(itemId(id))
    if (configHelper.loadConfig().activePrepPack === id) configHelper.updateConfig({ activePrepPack: "" })
    live.emitNow()
    return { ok: true }
  })
  ipcMain.handle("prep-set-active", (_event, id: string) => {
    const value = itemId(id) && prep?.get(itemId(id)) ? itemId(id) : ""
    configHelper.updateConfig({ activePrepPack: value })
    live.emitNow()
    return { ok: true, active: value }
  })

  // ---------------------------------------------------------------- history & debriefs

  const noHistory = { ok: false, error: "Interview history isn't available." }

  ipcMain.handle("history-list", () => {
    if (!sessions) return { ok: true, sessions: [], progress: [], encrypted: false }
    return { ok: true, sessions: sessions.list(), progress: sessions.progress(), encrypted: sessions.encrypted }
  })
  ipcMain.handle("history-get", (_event, id: string) => {
    const s = itemId(id) ? sessions?.get(itemId(id)) : null
    return s ? { ok: true, session: s } : { ok: false, error: "That interview is no longer saved." }
  })
  ipcMain.handle("history-delete", (_event, id: string) => {
    if (!sessions) return noHistory
    if (!itemId(id)) return { ok: false, error: "That interview is no longer saved." }
    sessions.delete(itemId(id))
    return { ok: true }
  })
  ipcMain.handle("history-delete-all", () => {
    if (!sessions) return noHistory
    for (const s of sessions.list()) sessions.delete(s.id)
    return { ok: true }
  })
  ipcMain.handle("history-export", async (_event, id: string) => {
    const s = itemId(id) ? sessions?.get(itemId(id)) : null
    if (!s) return { ok: false, error: "That interview is no longer saved." }
    const win = getMainWindow()
    const safeTitle = s.title.replace(/[^\p{L}\p{N} _-]+/gu, "").trim().slice(0, 60) || "interview"
    const options = { title: "Save interview", defaultPath: `${safeTitle}.md`, filters: [{ name: "Markdown", extensions: ["md"] }] }
    const result = win ? await dialog.showSaveDialog(win, options) : await dialog.showSaveDialog(options)
    if (result.canceled || !result.filePath) return { ok: false, canceled: true }
    fs.writeFileSync(result.filePath, sessionToMarkdown(s), "utf8")
    return { ok: true, path: result.filePath }
  })
  ipcMain.handle("history-debrief", (_event, id: string) => live.runDebrief(itemId(id)))
  ipcMain.handle("history-share", (_event, id: string) => live.shareSession(itemId(id)))
}
