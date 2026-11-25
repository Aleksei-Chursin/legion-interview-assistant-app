// Live mode orchestration in the main process:
// renderer audio -> transcribers -> transcript -> answers, actions, chat -> renderer,
// plus the interview session that becomes a debrief when live mode stops.

import { configHelper } from "../ConfigHelper"
import { authHelper, type Account, type Feature } from "../AuthHelper"
import { apiUrl } from "../legionConfig"
import { LiveSource, TranscriptLine, TranscriptStore, looksLikeQuestion } from "./transcriptStore"
import { TranscriberStatus, WSFactory } from "./realtimeTranscriber"
import { AnySessionInfo, LiveTranscriber } from "./transcriber"
import { postAssistJson, postJson, streamAssist, type AssistDeps, type AssistEvent } from "./assistClient"
import { buildAssistBody, searchQuery, type ContextInput } from "./context"
import { ChatMessage, ChatThread, parseCommand } from "./chat"
import { isOpenDesignPrompt, isQuestionsForUs, refersToScreen } from "./triggers"
import type { ScreenContext } from "./screenContext"
import type { PrepManager } from "../prep/prepManager"
import { computeMetrics } from "../sessions/metrics"
import { companiesFromJob, redactDeep } from "../sessions/redact"
import { sessionTitle, type Debrief, type DebriefStatus, type Session, type SessionStore } from "../sessions/sessionStore"

export type AnswerStatus = "idle" | "thinking" | "streaming" | "done" | "error"
export type PanelKind = "recap" | "followups" | "clarify"

export interface AnswerBlock {
  text: string
  status: AnswerStatus
  error?: string
  question?: string
  answerId?: string
  stage?: string
  sources?: { title: string; url: string }[]
  screen?: boolean
  rating?: 1 | -1
  mode?: string
  version?: string | null
}

export interface LiveState {
  active: boolean
  sources: { source: LiveSource; status: TranscriberStatus }[]
  lines: TranscriptLine[]
  autoAnswer: boolean
  error?: string
  features: Partial<Record<Feature, boolean>>
  playbooks: { id: string; name: string }[]
  mode: { current: string; auto: boolean; confident: boolean; pinned: string }
  answer: AnswerBlock
  deep: AnswerBlock
  panel: { kind: PanelKind | null; status: "idle" | "loading" | "done" | "error"; result?: unknown; error?: string; auto?: boolean; answerId?: string }
  chat: { messages: ChatMessage[]; busy: boolean }
  hints: { clarify: boolean }
  prepPack: { id: string; name: string } | null
  session: { id: string; debriefStatus: DebriefStatus; error?: string } | null
  screenRegion: boolean
}

export interface LiveDeps {
  send: (state: LiveState) => void
  getProblemContext: () => string
  createSocket: WSFactory
  getSession?: (source: LiveSource) => Promise<AnySessionInfo>
  autoAnswerDelayMs?: number
  /** Delay before a stopped session is saved, so the last transcripts can arrive. */
  finalizeDelayMs?: number
  screen?: ScreenContext | null
  prep?: PrepManager | null
  sessions?: SessionStore | null
  fetchImpl?: typeof fetch
  getAccount?: () => Promise<Account | null>
  now?: () => number
  /** True while a screenshot answer (or its screenshots) is on screen: no automatic live answers then. */
  screenshotAnswerShown?: () => boolean
  /** "Answer that" / smart answer: the live answer replaces the screenshot answer on screen. */
  hideScreenshotAnswer?: () => void
}

export function toInt16(data: unknown): Int16Array {
  if (data instanceof Int16Array) return data
  if (data instanceof ArrayBuffer) return new Int16Array(data.slice(0, data.byteLength - (data.byteLength % 2)))
  if (ArrayBuffer.isView(data)) {
    const view = data as ArrayBufferView
    const len = view.byteLength - (view.byteLength % 2)
    const copy = new Uint8Array(len)
    copy.set(new Uint8Array(view.buffer, view.byteOffset, len))
    return new Int16Array(copy.buffer)
  }
  return new Int16Array(0)
}

/** Default: ask the Legion server for a short-lived transcription key. */
async function sessionFromServer(source: LiveSource): Promise<AnySessionInfo> {
  const token = configHelper.loadConfig().sessionToken
  if (!token) throw new Error("Please log in again.")
  const res = await fetch(`${apiUrl()}/v1/live/session`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify({ source, language: configHelper.loadConfig().liveInterviewLanguage || "en" })
  })
  const text = await res.text()
  if (!res.ok) {
    authHelper.inspectResponse(res.status, text)
    let message = `Server error (${res.status})`
    try {
      message = JSON.parse(text)?.error?.message || message
    } catch {
      /* keep default */
    }
    throw new Error(message)
  }
  return JSON.parse(text) as AnySessionInfo
}

const emptyAnswer = (): AnswerBlock => ({ text: "", status: "idle" })

interface ActiveSession {
  id: string
  startedAt: number
  shownAnswers: Session["shownAnswers"]
  prepPackId?: string
  prepPackName?: string
  /** Finished lines of this session (kept even if the member clears the transcript on screen). */
  lines: Map<string, TranscriptLine>
}

export class LiveHelper {
  readonly store = new TranscriptStore()
  private transcribers = new Map<LiveSource, LiveTranscriber>()
  private answer: AnswerBlock = emptyAnswer()
  private deep: AnswerBlock = emptyAnswer()
  private panel: LiveState["panel"] = { kind: null, status: "idle" }
  private chat = new ChatThread()
  private chatBusy = false
  private hints = { clarify: false }
  private mode = { current: "general", auto: true, confident: false }
  private features: Partial<Record<Feature, boolean>> = {}
  private playbooks: { id: string; name: string }[] = []
  private answerAbort: AbortController | null = null
  private deepAbort: AbortController | null = null
  private panelAbort: AbortController | null = null
  private chatAbort: AbortController | null = null
  private active = false
  private lastError: string | undefined
  private autoTimer: ReturnType<typeof setTimeout> | null = null
  private emitTimer: ReturnType<typeof setTimeout> | null = null
  private current: ActiveSession | null = null
  private finalizing = new Set<ActiveSession>()
  private lastSession: LiveState["session"] = null
  private readonly getSession: (source: LiveSource) => Promise<AnySessionInfo>
  private readonly now: () => number

  constructor(private readonly deps: LiveDeps) {
    this.getSession = deps.getSession || sessionFromServer
    this.now = deps.now || Date.now
    this.store.on("change", () => this.emitSoon())
    this.store.on("final", (line: TranscriptLine) => this.onFinalLine(line))
  }

  get isActive(): boolean {
    return this.active
  }

  private assistDeps(): AssistDeps | null {
    const token = configHelper.loadConfig().sessionToken
    if (!token) return null
    return {
      apiUrl: apiUrl(),
      token,
      inspect: (status, body) => authHelper.inspectResponse(status, body),
      fetchImpl: this.deps.fetchImpl
    }
  }

  /** Features and playbooks this member has (from /v1/me). */
  async refreshAccount(): Promise<void> {
    try {
      const account = this.deps.getAccount
        ? await this.deps.getAccount()
        : await authHelper.getAccount().then((r) => (r.ok ? r.account : null))
      if (account) {
        this.features = account.features || {}
        this.playbooks = account.playbooks || []
      }
    } catch (err) {
      console.warn("[live] could not load account features:", err)
    }
    this.emitSoon()
  }

  // ---------------------------------------------------------------- lifecycle

  async start(sources: LiveSource[]): Promise<{ ok: boolean; error?: string }> {
    if (!configHelper.hasApiKey()) return { ok: false, error: "Please log in first." }
    const unique = [...new Set(sources)].filter((s) => s === "system" || s === "mic")
    if (unique.length === 0) return { ok: false, error: "No audio source to listen to." }

    this.stop(false)
    this.active = true
    this.lastError = undefined
    this.hints = { clarify: false }
    this.deps.screen?.reset()
    const config = configHelper.loadConfig()
    this.mode = { current: config.livePinnedMode !== "auto" ? config.livePinnedMode : "general", auto: true, confident: false }
    const pack = config.activePrepPack && this.deps.prep ? this.deps.prep.get(config.activePrepPack) : null
    this.current = {
      lines: new Map(),
      id: `s${this.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`,
      startedAt: this.now(),
      shownAnswers: [],
      prepPackId: pack?.id,
      prepPackName: pack?.name
    }
    if (this.deps.sessions && config.historyRetentionDays > 0) {
      try {
        this.deps.sessions.cleanup(config.historyRetentionDays)
      } catch (err) {
        console.warn("[live] history clean-up failed:", err)
      }
    }
    void this.refreshAccount()

    for (const source of unique) {
      const t = new LiveTranscriber({
        source,
        store: this.store,
        getSession: this.getSession,
        createSocket: this.deps.createSocket,
        now: this.now
      })
      t.on("status", () => this.emitSoon())
      t.on("fatal", (message: string) => {
        this.lastError = message
        if ([...this.transcribers.values()].every((x) => x.status === "error")) this.active = false
        this.emitSoon()
      })
      this.transcribers.set(source, t)
    }
    await Promise.all([...this.transcribers.values()].map((t) => t.start()))

    if ([...this.transcribers.values()].every((t) => t.status === "error")) {
      this.active = false
      this.transcribers.clear()
      this.current = null
      this.emitNow()
      return { ok: false, error: this.lastError || "Couldn't start live transcription." }
    }
    this.emitNow()
    return { ok: true }
  }

  pushAudio(source: LiveSource, data: unknown): void {
    if (!this.active) return
    this.transcribers.get(source)?.pushAudio(toInt16(data))
  }

  stop(emit = true): void {
    for (const t of this.transcribers.values()) t.stop()
    this.transcribers.clear()
    this.active = false
    if (this.autoTimer) clearTimeout(this.autoTimer)
    this.autoTimer = null
    const finished = this.current
    this.current = null
    if (finished) {
      this.finalizing.add(finished)
      const delay = this.deps.finalizeDelayMs ?? 3000
      const run = () => void this.finalizeSession(finished).finally(() => this.finalizing.delete(finished))
      if (delay > 0) setTimeout(run, delay)
      else run()
    }
    if (emit) this.emitNow()
  }

  /**
   * Clears the answers on screen (live answer, smart answer, recap and question panels) but keeps
   * listening and keeps the transcript. Used by "Start over" and when a screenshot answer starts.
   */
  clearAnswers(): void {
    for (const a of [this.answerAbort, this.deepAbort, this.panelAbort]) a?.abort()
    this.answerAbort = this.deepAbort = this.panelAbort = null
    if (this.autoTimer) clearTimeout(this.autoTimer)
    this.autoTimer = null
    this.answer = emptyAnswer()
    this.deep = emptyAnswer()
    this.panel = { kind: null, status: "idle" }
    this.hints = { clarify: false }
    this.emitNow()
  }

  clear(): void {
    for (const a of [this.answerAbort, this.deepAbort, this.panelAbort, this.chatAbort]) a?.abort()
    this.answer = emptyAnswer()
    this.deep = emptyAnswer()
    this.panel = { kind: null, status: "idle" }
    this.hints = { clarify: false }
    this.store.clear()
    this.emitNow()
  }

  // ---------------------------------------------------------------- context

  private settings() {
    const c = configHelper.loadConfig()
    return {
      liveProfile: c.liveProfile,
      liveNativeLanguage: c.liveNativeLanguage,
      livePlainEnglish: c.livePlainEnglish,
      livePinnedMode: c.livePinnedMode
    }
  }

  private docsFor(question?: string, summary = false): string {
    const id = configHelper.loadConfig().activePrepPack
    if (!id || !this.deps.prep || !this.features.prep) return ""
    try {
      return summary ? this.deps.prep.summaryFor(id) : this.deps.prep.excerptFor(id, searchQuery(this.store.forAnswer(), question))
    } catch {
      return ""
    }
  }

  private async screenFor(extraText = ""): Promise<{ data: string; media_type: string } | null> {
    if (!this.features.screen || !this.deps.screen) return null
    const policy = configHelper.loadConfig().liveScreen
    const recent = this.store.forAnswer(3).map((l) => l.text).join(" ")
    return this.deps.screen.maybeAttach(policy, refersToScreen(`${recent} ${extraText}`))
  }

  private async body(action: ContextInput["action"], extra: Partial<ContextInput> = {}): Promise<Record<string, unknown>> {
    return buildAssistBody({
      action,
      lines: this.store.forAnswer(60),
      settings: this.settings(),
      previousMode: this.mode.auto ? this.mode.current : undefined,
      problemContext: this.deps.getProblemContext(),
      ...extra
    })
  }

  private applyMeta(block: AnswerBlock, e: AssistEvent): void {
    if (!("meta" in e)) return
    block.answerId = e.meta.answer_id
    block.screen = e.meta.screen
    block.mode = e.meta.mode
    block.version = e.meta.version
    if (e.meta.mode_auto) this.mode = { current: e.meta.mode, auto: true, confident: e.meta.mode_confident }
    else this.mode = { current: e.meta.mode, auto: false, confident: true }
  }

  private remember(kind: "answer" | "deep" | "chat", question: string | undefined, answer: string): void {
    if (!this.current || !answer.trim()) return
    this.current.shownAnswers.push({ question: question || "", answer: answer.trim(), kind })
    if (this.current.shownAnswers.length > 60) this.current.shownAnswers.shift()
  }

  // ---------------------------------------------------------------- answers

  /**
   * Suggest what to say now (shortcut, button, or automatically on a question). Asked for by the member
   * (`manual`), it replaces a screenshot answer on screen, so only one answer shows at a time.
   */
  async answerNow(opts: { manual?: boolean } = {}): Promise<void> {
    const transcript = this.store.forAnswer()
    if (opts.manual && transcript.length > 0) this.deps.hideScreenshotAnswer?.()
    if (transcript.length === 0) {
      this.answer = { text: "", status: "error", error: "Nothing transcribed yet. Turn on live mode and wait for the interviewer to speak." }
      this.emitNow()
      return
    }
    const deps = this.assistDeps()
    if (!deps) return
    this.answerAbort?.abort()
    const abort = new AbortController()
    this.answerAbort = abort
    const question = [...transcript].reverse().find((l) => l.speaker === "interviewer")?.text
    this.answer = { text: "", status: "thinking", question }
    this.emitNow()
    try {
      const screen = await this.screenFor()
      const body = await this.body("answer", { docs: this.docsFor(), screen })
      await streamAssist(body, deps, (e) => {
        if (abort.signal.aborted) return
        this.applyMeta(this.answer, e)
        if ("delta" in e) {
          this.answer.text += e.delta
          this.answer.status = "streaming"
        }
        this.emitSoon()
      }, abort.signal)
      if (!abort.signal.aborted) {
        this.answer.status = "done"
        this.remember("answer", question, this.answer.text)
      }
    } catch (err) {
      if (abort.signal.aborted) return
      this.answer.status = "error"
      this.answer.error = err instanceof Error ? err.message : String(err)
    } finally {
      if (this.answerAbort === abort) this.answerAbort = null
      if (!abort.signal.aborted) this.emitNow()
    }
  }

  /** Smart mode: a deeper answer that arrives below the fast one. */
  async deepAnswer(extra?: string, opts: { manual?: boolean } = {}): Promise<void> {
    if (!this.features.deep) {
      this.deep = { text: "", status: "error", error: "Smart mode isn't available on your account yet." }
      this.emitNow()
      return
    }
    const transcript = this.store.forAnswer()
    if (transcript.length === 0 && !extra) {
      this.deep = { text: "", status: "error", error: "Nothing transcribed yet." }
      this.emitNow()
      return
    }
    const deps = this.assistDeps()
    if (!deps) return
    this.deepAbort?.abort()
    const abort = new AbortController()
    this.deepAbort = abort
    const question = extra || [...transcript].reverse().find((l) => l.speaker === "interviewer")?.text
    if (opts.manual) this.deps.hideScreenshotAnswer?.()
    this.deep = { text: "", status: "thinking", question, stage: "starting" }
    this.emitNow()
    try {
      const screen = await this.screenFor(extra)
      const lines = extra ? [...transcript, { speaker: "interviewer" as const, text: extra }] : transcript
      const body = buildAssistBody({
        action: "deep",
        lines,
        settings: this.settings(),
        previousMode: this.mode.auto ? this.mode.current : undefined,
        problemContext: this.deps.getProblemContext(),
        docs: this.docsFor(extra),
        screen
      })
      await streamAssist(body, deps, (e) => {
        if (abort.signal.aborted) return
        this.applyMeta(this.deep, e)
        if ("stage" in e) this.deep.stage = e.stage
        if ("delta" in e) {
          this.deep.text += e.delta
          this.deep.status = "streaming"
          this.deep.stage = undefined
        }
        if ("sources" in e) this.deep.sources = e.sources
        this.emitSoon()
      }, abort.signal)
      if (!abort.signal.aborted) {
        this.deep.status = "done"
        this.deep.stage = undefined
        this.remember("deep", question, this.deep.text)
      }
    } catch (err) {
      if (abort.signal.aborted) return
      this.deep.status = "error"
      this.deep.stage = undefined
      this.deep.error = err instanceof Error ? err.message : String(err)
    } finally {
      if (this.deepAbort === abort) this.deepAbort = null
      if (!abort.signal.aborted) this.emitNow()
    }
  }

  cancelDeep(): void {
    if (!this.deepAbort) return
    this.deepAbort.abort()
    this.deepAbort = null
    this.deep = emptyAnswer()
    this.emitNow()
  }

  // ---------------------------------------------------------------- recap / follow-ups / clarify

  async runAction(kind: PanelKind, auto = false): Promise<void> {
    if (!this.features.actions) {
      this.panel = { kind, status: "error", error: "This isn't available on your account yet." }
      this.emitNow()
      return
    }
    if (this.store.forAnswer().length === 0) {
      this.panel = { kind, status: "error", error: "Nothing transcribed yet." }
      this.emitNow()
      return
    }
    const deps = this.assistDeps()
    if (!deps) return
    this.panelAbort?.abort()
    const abort = new AbortController()
    this.panelAbort = abort
    this.panel = { kind, status: "loading", auto }
    if (kind === "clarify") this.hints.clarify = false
    this.emitNow()
    try {
      const body = await this.body(kind, { docs: this.docsFor(undefined, kind === "followups") })
      const { result, answer_id } = await postAssistJson(body, deps, abort.signal)
      if (abort.signal.aborted) return
      this.panel = { kind, status: "done", result, auto, answerId: answer_id }
    } catch (err) {
      if (abort.signal.aborted) return
      this.panel = { kind, status: "error", error: err instanceof Error ? err.message : String(err), auto }
    } finally {
      if (this.panelAbort === abort) this.panelAbort = null
      if (!abort.signal.aborted) this.emitNow()
    }
  }

  closePanel(): void {
    this.panelAbort?.abort()
    this.panel = { kind: null, status: "idle" }
    this.emitNow()
  }

  // ---------------------------------------------------------------- chat

  async chatSend(text: string): Promise<void> {
    const parsed = parseCommand(text, this.answer.text || this.deep.text)
    if (parsed.kind === "empty") return
    if (parsed.kind === "action") {
      if (parsed.action === "deep") return this.deepAnswer(parsed.extra)
      return this.runAction(parsed.action)
    }
    if (!this.features.chat) {
      this.chat.add({ role: "assistant", content: "Typed questions aren't available on your account yet.", status: "error" })
      this.emitNow()
      return
    }
    const deps = this.assistDeps()
    if (!deps) return
    this.chatAbort?.abort()
    const abort = new AbortController()
    this.chatAbort = abort
    const history = this.chat.history()
    this.chat.add({ role: "user", content: parsed.question, display: parsed.display, status: "done" })
    const reply = this.chat.add({ role: "assistant", content: "", status: "streaming" })
    this.chatBusy = true
    this.emitNow()
    try {
      const screen = await this.screenFor(parsed.question)
      const body = await this.body("chat", {
        question: parsed.question,
        messages: history,
        docs: this.docsFor(parsed.question),
        screen
      })
      await streamAssist(body, deps, (e) => {
        if (abort.signal.aborted) return
        if ("meta" in e) reply.answerId = e.meta.answer_id
        if ("delta" in e) reply.content += e.delta
        this.emitSoon()
      }, abort.signal)
      if (!abort.signal.aborted) {
        reply.status = "done"
        this.remember("chat", parsed.display, reply.content)
      }
    } catch (err) {
      if (abort.signal.aborted) return
      reply.status = "error"
      reply.content = err instanceof Error ? err.message : String(err)
    } finally {
      if (this.chatAbort === abort) this.chatAbort = null
      this.chatBusy = false
      if (!abort.signal.aborted) this.emitNow()
    }
  }

  chatClear(): void {
    this.chatAbort?.abort()
    this.chat.clear()
    this.chatBusy = false
    this.emitNow()
  }

  // ---------------------------------------------------------------- feedback & modes

  async feedback(target: "answer" | "deep" | "panel" | { chatIndex: number }, rating: 1 | -1): Promise<void> {
    let answerId: string | undefined
    let action = "answer"
    let playbook: string | undefined
    let version: string | null | undefined
    if (target === "answer" || target === "deep") {
      const block = target === "answer" ? this.answer : this.deep
      answerId = block.answerId
      action = target
      playbook = block.mode
      version = block.version
      block.rating = rating
    } else if (target === "panel") {
      answerId = this.panel.answerId
      action = this.panel.kind || "panel"
    } else {
      const msg = this.chat.messages[target.chatIndex]
      answerId = msg?.answerId
      action = "chat"
    }
    if (!answerId) return
    this.emitSoon()
    const deps = this.assistDeps()
    if (!deps) return
    try {
      await postJson("/v1/feedback", { answer_id: answerId, rating, action, playbook, version: version || undefined }, deps)
    } catch (err) {
      console.warn("[live] feedback failed:", err)
    }
  }

  setMode(id: string): void {
    const pinned = id && id !== "auto" ? id : "auto"
    configHelper.updateConfig({ livePinnedMode: pinned })
    if (pinned !== "auto") this.mode = { current: pinned, auto: false, confident: true }
    else this.mode = { ...this.mode, auto: true }
    this.emitNow()
  }

  // ---------------------------------------------------------------- automatic behaviour

  private onFinalLine(line: TranscriptLine): void {
    // Late transcripts after "stop" still belong to the session that is being saved.
    const owner = this.current || [...this.finalizing].pop()
    owner?.lines.set(line.id, line)
    if (!this.active || line.speaker !== "interviewer") return
    if (isOpenDesignPrompt(line.text) && this.features.actions) {
      this.hints.clarify = true
      this.emitSoon()
    }
    const config = configHelper.loadConfig()
    if (!config.liveAutoAnswer) return
    // A screenshot answer is on screen: don't push a live answer over it (Answer that still works).
    const screenshotShown = () => this.deps.screenshotAnswerShown?.() === true
    if (screenshotShown()) return
    if (isQuestionsForUs(line.text) && this.features.actions) {
      if (this.autoTimer) clearTimeout(this.autoTimer)
      this.autoTimer = setTimeout(() => {
        this.autoTimer = null
        if (this.active && !screenshotShown() && this.store.isLatestFromInterviewer(line.id)) void this.runAction("followups", true)
      }, this.deps.autoAnswerDelayMs ?? 600)
      return
    }
    if (!looksLikeQuestion(line.text)) return
    if (this.autoTimer) clearTimeout(this.autoTimer)
    // Wait a beat: if the interviewer keeps talking, answer the fuller question instead.
    this.autoTimer = setTimeout(() => {
      this.autoTimer = null
      if (!this.active || screenshotShown() || !this.store.isLatestFromInterviewer(line.id)) return
      void this.answerNow()
    }, this.deps.autoAnswerDelayMs ?? 600)
  }

  // ---------------------------------------------------------------- sessions & debrief

  private async finalizeSession(s: ActiveSession): Promise<void> {
    const store = this.deps.sessions
    const config = configHelper.loadConfig()
    if (!store || config.historyRetentionDays < 0) return
    const lines = [...s.lines.values()]
      .filter((l) => l.text.trim())
      .sort((a, b) => a.at - b.at)
      .map((l) => ({ speaker: l.speaker, text: l.text, startMs: l.startMs, endMs: l.endMs }))
    if (!lines.some((l) => l.speaker === "interviewer")) return
    const session: Session = {
      id: s.id,
      startedAt: s.startedAt,
      endedAt: this.now(),
      title: sessionTitle(s.prepPackName, lines),
      prepPackId: s.prepPackId,
      prepPackName: s.prepPackName,
      lines,
      shownAnswers: s.shownAnswers,
      metrics: computeMetrics(lines),
      debriefStatus: "none"
    }
    try {
      store.save(session)
    } catch (err) {
      console.error("[live] could not save the session:", err)
      return
    }
    this.lastSession = { id: session.id, debriefStatus: "none" }
    this.emitSoon()
    const interviewerLines = lines.filter((l) => l.speaker === "interviewer").length
    if (config.autoDebrief && this.features.debrief && interviewerLines >= 2) await this.runDebrief(session.id)
  }

  /** Writes (or rewrites) the debrief for a saved session. */
  async runDebrief(id: string): Promise<{ ok: boolean; error?: string }> {
    const store = this.deps.sessions
    const s = store?.get(id)
    if (!store || !s) return { ok: false, error: "That interview is no longer saved." }
    const deps = this.assistDeps()
    if (!deps) return { ok: false, error: "Please log in again." }
    s.debriefStatus = "running"
    s.debriefError = undefined
    store.save(s)
    if (this.lastSession?.id === id || !this.lastSession) this.lastSession = { id, debriefStatus: "running" }
    this.emitSoon()
    try {
      const pack = s.prepPackId && this.deps.prep ? this.deps.prep.summaryFor(s.prepPackId) : ""
      const body: Record<string, unknown> = {
        action: "debrief",
        transcript: s.lines.map((l) => ({ speaker: l.speaker, text: l.text })),
        metrics: s.metrics,
        shown_answers: s.shownAnswers.map((a) => ({ question: a.question, answer: a.answer })),
        profile: configHelper.loadConfig().liveProfile || undefined,
        docs: pack || undefined
      }
      const { result } = await postAssistJson<Debrief>(body, deps)
      s.debrief = result
      s.debriefStatus = "done"
    } catch (err) {
      s.debriefStatus = "error"
      s.debriefError = err instanceof Error ? err.message : String(err)
    }
    store.save(s)
    if (this.lastSession?.id === id) this.lastSession = { id, debriefStatus: s.debriefStatus, error: s.debriefError }
    this.emitNow()
    return s.debriefStatus === "done" ? { ok: true } : { ok: false, error: s.debriefError }
  }

  /** Anonymises the debrief and shares it with the Legion (member's explicit choice). */
  async shareSession(id: string): Promise<{ ok: boolean; error?: string }> {
    const store = this.deps.sessions
    const s = store?.get(id)
    if (!store || !s?.debrief) return { ok: false, error: "There's no debrief to share yet." }
    const deps = this.assistDeps()
    if (!deps) return { ok: false, error: "Please log in again." }
    const pack = s.prepPackId && this.deps.prep ? this.deps.prep.get(s.prepPackId) : null
    const companies = [...companiesFromJob(pack?.job || ""), ...(s.prepPackName ? [s.prepPackName] : [])]
    const anonymised = redactDeep({ ...s.debrief, thank_you_email: undefined }, { companies })
    try {
      await postJson("/v1/debrief/share", { debrief: { ...anonymised, metrics: s.metrics } }, deps)
      s.shared = true
      store.save(s)
      return { ok: true }
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) }
    }
  }

  // ---------------------------------------------------------------- state

  getState(): LiveState {
    const config = configHelper.loadConfig()
    const pack = config.activePrepPack && this.deps.prep ? this.deps.prep.list().find((p) => p.id === config.activePrepPack) : null
    return {
      active: this.active,
      sources: [...this.transcribers.values()].map((t) => ({ source: t.source, status: t.status })),
      lines: this.store.snapshot(40),
      autoAnswer: config.liveAutoAnswer,
      error: this.lastError,
      features: { ...this.features },
      playbooks: this.playbooks,
      mode: { ...this.mode, pinned: config.livePinnedMode || "auto" },
      answer: { ...this.answer },
      deep: { ...this.deep },
      panel: { ...this.panel },
      chat: { messages: this.chat.messages.map((m) => ({ ...m })), busy: this.chatBusy },
      hints: { ...this.hints },
      prepPack: pack ? { id: pack.id, name: pack.name } : null,
      session: this.lastSession ? { ...this.lastSession } : null,
      screenRegion: Boolean(config.liveRegion)
    }
  }

  emitNow(): void {
    if (this.emitTimer) clearTimeout(this.emitTimer)
    this.emitTimer = null
    this.deps.send(this.getState())
  }

  private emitSoon(): void {
    if (this.emitTimer) return
    this.emitTimer = setTimeout(() => this.emitNow(), 80)
  }
}

/** Turns the problem extracted from screenshots into context for live answers. */
export function problemContext(problemInfo: any): string {
  if (!problemInfo) return ""
  if (typeof problemInfo === "string") return problemInfo.slice(0, 3000)
  const parts = [
    problemInfo.problem_statement,
    problemInfo.constraints && `Constraints: ${problemInfo.constraints}`,
    problemInfo.example_input && `Example input: ${problemInfo.example_input}`,
    problemInfo.example_output && `Example output: ${problemInfo.example_output}`
  ].filter((p) => typeof p === "string" && p.trim())
  return parts.join("\n").slice(0, 3000)
}
