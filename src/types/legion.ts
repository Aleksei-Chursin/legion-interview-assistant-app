export type LegionProviderId = "openai" | "gemini" | "anthropic"

export interface LegionProvider {
  id: LegionProviderId
  name: string
  models: string[]
}

export interface LegionAccount {
  email: string
  default_provider: LegionProviderId | null
  providers: LegionProvider[]
  usage_today: number
  daily_limit: number
  /** Legion level (from the member's subscription); older servers send none. */
  level?: { id: "recruit" | "legionary" | "centurion"; name: string }
  /** AI tokens this calendar month for the level. */
  allowance?: { tokens_used: number; tokens_limit: number; renews_on: string }
  /** Legion Credits, used once the monthly allowance runs out (null: credits are off or unreachable). */
  credits?: LegionCredits | null
  /** The member's invite link (null: credits are off, or not a paying member). */
  invite?: LegionInvite | null
  live?: LegionLiveInfo
  features?: Partial<Record<LegionFeature, boolean>>
  playbooks?: { id: string; name: string }[]
  limits?: Record<"deep" | "prep" | "debrief", { used: number; limit: number }>
}

export interface LegionCredits {
  available: number
  pending: number
  pending_until: number | null
  expiring_soon: number
  expiring_at: number | null
}

export interface LegionInvite {
  url: string
  friend_credits: number
  referrer_credits: number
  hold_days: number
  joined: number
  pending: number
}

export type LegionFeature = "screen" | "chat" | "actions" | "deep" | "prep" | "debrief" | "debrief_share" | "playbooks"

export interface LegionLiveInfo {
  enabled: boolean
  sessions_today: number
  sessions_limit: number
}

export interface LiveLine {
  id: string
  source: "system" | "mic"
  speaker: "interviewer" | "me"
  text: string
  final: boolean
  at: number
}

export type AnswerStatus = "idle" | "thinking" | "streaming" | "done" | "error"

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

export type PanelKind = "recap" | "followups" | "clarify"

export interface RecapResult {
  summary: string
  questions: { question: string; status: "answered" | "partial" | "open" }[]
  promises: string[]
  interviewer_focus: string[]
}
export interface FollowupsResult {
  groups: { title: string; questions: string[] }[]
}
export interface ClarifyResult {
  questions: { question: string; why: string }[]
}

export interface ChatMessage {
  role: "user" | "assistant"
  content: string
  display?: string
  status?: "streaming" | "done" | "error"
  answerId?: string
}

export interface LiveState {
  active: boolean
  sources: { source: "system" | "mic"; status: "connecting" | "live" | "reconnecting" | "stopped" | "error" }[]
  lines: LiveLine[]
  autoAnswer: boolean
  error?: string
  features: Partial<Record<LegionFeature, boolean>>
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

// ---- prep packs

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

// ---- interview history

export type DebriefStatus = "none" | "running" | "done" | "error"

export interface DebriefQuestion {
  question: string
  answer_summary: string
  scores: { structure: number; relevance: number; depth: number }
  better_answer: string
}

export interface Debrief {
  questions: DebriefQuestion[]
  strengths: string[]
  improvements: string[]
  thank_you_email: { subject: string; body: string }
  next_steps: string[]
}

export interface Metrics {
  has_mic: boolean
  duration_min: number
  questions_asked: number
  talk_share: number | null
  answers: { count: number; avg_sec: number | null; longest_sec: number | null }
  response_latency_sec: number | null
  fillers_per_min: number | null
  filler_counts: Record<string, number>
  interruptions: number
}

export interface SavedSession {
  id: string
  startedAt: number
  endedAt: number
  title: string
  prepPackId?: string
  prepPackName?: string
  lines: { speaker: "interviewer" | "me"; text: string; startMs?: number; endMs?: number }[]
  shownAnswers: { question: string; answer: string; kind: "answer" | "deep" | "chat" }[]
  metrics: Metrics
  debrief?: Debrief
  debriefStatus: DebriefStatus
  debriefError?: string
  shared?: boolean
}

export interface SessionSummary {
  id: string
  startedAt: number
  endedAt: number
  title: string
  questions: number
  debriefStatus: DebriefStatus
  avgScore: number | null
}

export interface LegionConfig {
  accountEmail: string
  apiProvider: LegionProviderId
  extractionModel: string
  solutionModel: string
  debuggingModel: string
  language: string
  opacity: number
  theme: import("../../electron/appearance").ThemeChoice
  transparency: number
  liveUseMic: boolean
  liveNoticeSeen?: boolean
  liveAutoAnswer: boolean
  liveProfile: string
  liveNativeLanguage: string
  livePlainEnglish: boolean
  liveScreen: "smart" | "always" | "never"
  liveRegion: { x: number; y: number; width: number; height: number } | null
  livePinnedMode: string
  historyRetentionDays: number
  autoDebrief: boolean
  activePrepPack: string
  liveInterviewLanguage: string
  liveMicDeviceId: string
}

type Ok<T = {}> = Promise<({ ok: true } & T) | { ok: false; error: string; canceled?: boolean }>

/** Live, prep and history methods the preload script adds to window.electronAPI. */
export interface ShortcutItem {
  id: string
  label: string
  description?: string
  group: string
  accelerator: string
  default: string
  /** ok = works; off = no key; taken = another app already uses the key; invalid = the system refused it. */
  state: "ok" | "off" | "taken" | "invalid"
  warning?: string
  /** Why it doesn't work, e.g. which program probably owns the key. */
  problem?: string
}

export interface ShortcutList {
  platform: string
  paused: boolean
  items: ShortcutItem[]
}

export interface ShortcutSetResult {
  ok: boolean
  error?: string
  warning?: string
  list?: ShortcutList
}

export interface PartialSolution {
  code: string
  thoughts: string[]
  time_complexity: string
  space_complexity: string
}

export interface LegionLiveApi {
  getShortcuts: () => Promise<ShortcutList | null>
  setShortcut: (id: string, accelerator: string) => Promise<ShortcutSetResult>
  resetShortcuts: () => Promise<ShortcutList | null>
  pauseShortcuts: () => Promise<boolean>
  resumeShortcuts: () => Promise<boolean>
  onShortcutsChanged: (callback: (list: ShortcutList) => void) => () => void
  openSettings: () => Promise<unknown>
  /** Answer what's on screen: screenshot (if none yet) and solve. */
  solveScreen: () => Promise<unknown>
  openLog: () => Promise<{ ok: boolean; error?: string; path?: string }>
  copyLog: () => Promise<{ ok: boolean; error?: string; lines?: number; path?: string }>
  closeSettings: () => Promise<unknown>
  minimizeWindow: () => Promise<unknown>
  onSolutionPartial: (callback: (data: PartialSolution) => void) => () => void
  liveRefresh: () => Promise<LiveState>
  liveDeep: (extra?: string) => Promise<{ ok: boolean }>
  liveDeepCancel: () => Promise<{ ok: boolean }>
  liveAction: (kind: PanelKind) => Promise<{ ok: boolean; error?: string }>
  livePanelClose: () => Promise<{ ok: boolean }>
  liveChatSend: (text: string) => Promise<{ ok: boolean }>
  liveChatClear: () => Promise<{ ok: boolean }>
  liveFeedback: (target: "answer" | "deep" | "panel" | { chatIndex: number }, rating: 1 | -1) => Promise<{ ok: boolean }>
  liveSetMode: (id: string) => Promise<{ ok: boolean }>
  liveSelectRegion: () => Promise<{ ok: boolean }>
  liveClearRegion: () => Promise<{ ok: boolean }>
  onLiveDeepShortcut: (callback: () => void) => () => void
  onLiveChatShortcut: (callback: () => void) => () => void
  prepList: () => Promise<{ ok: true; packs: PrepSummary[]; active: string }>
  prepGet: (id: string) => Ok<{ pack: PrepPack }>
  prepPickFiles: () => Ok<{ files: { name: string; size: number; path: string }[] }>
  prepCreate: (input: { name: string; job: string; notes: string; files: { name: string; path?: string; text?: string }[] }) => Ok<{ pack: PrepPack }>
  prepUpdate: (id: string, patch: Partial<Pick<PrepPack, "name" | "job" | "notes" | "stories">>) => Ok<{ pack: PrepPack }>
  prepDelete: (id: string) => Ok
  prepSetActive: (id: string) => Promise<{ ok: true; active: string }>
  historyList: () => Promise<{ ok: true; sessions: SessionSummary[]; progress: { id: string; startedAt: number; avgScore: number }[]; encrypted: boolean }>
  historyGet: (id: string) => Ok<{ session: SavedSession }>
  historyDelete: (id: string) => Ok
  historyDeleteAll: () => Ok
  historyExport: (id: string) => Ok<{ path: string }>
  historyDebrief: (id: string) => Ok
  historyShare: (id: string) => Ok
}
