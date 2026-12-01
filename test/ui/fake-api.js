// A stand-in for window.electronAPI so the live UI can run in a normal browser.
// The tests drive it through window.__fake: push live state, look at calls, tweak answers.
;(() => {
  const calls = []
  const listeners = { state: new Set(), toggle: new Set(), answer: new Set(), deep: new Set(), chat: new Set() }
  const features = { screen: true, chat: true, actions: true, deep: true, prep: true, debrief: true, debrief_share: true, playbooks: true }
  const idle = () => ({ text: "", status: "idle" })
  let live = {
    active: false,
    sources: [],
    lines: [],
    autoAnswer: true,
    features,
    playbooks: [
      { id: "general", name: "General" },
      { id: "behavioral", name: "Behavioral" },
      { id: "coding", name: "Coding" },
      { id: "system_design", name: "System design" },
    ],
    mode: { current: "general", auto: true, confident: false, pinned: "auto" },
    answer: idle(),
    deep: idle(),
    panel: { kind: null, status: "idle" },
    chat: { messages: [], busy: false },
    hints: { clarify: false },
    prepPack: null,
    session: null,
    screenRegion: false,
  }
  let config = {
    liveUseMic: true,
    liveNoticeSeen: true,
    liveAutoAnswer: true,
    liveProfile: "",
    liveNativeLanguage: "Russian",
    livePlainEnglish: false,
    liveScreen: "smart",
    liveRegion: null,
    livePinnedMode: "auto",
    historyRetentionDays: 90,
    autoDebrief: true,
    activePrepPack: "",
    liveInterviewLanguage: "en",
    liveMicDeviceId: "",
  }
  const packs = []
  const sessions = []
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
  const emit = () => listeners.state.forEach((cb) => cb(JSON.parse(JSON.stringify(live))))
  const set = (patch) => {
    live = { ...live, ...(typeof patch === "function" ? patch(live) : patch) }
    emit()
  }
  const log = (name, ...args) => calls.push([name, ...args])
  const on = (kind) => (cb) => {
    listeners[kind].add(cb)
    return () => listeners[kind].delete(cb)
  }
  let n = 0
  // Same shapes the Legion server returns (server/src/schemas.ts).
  const RESULTS = {
    recap: {
      summary: "They asked about your Postgres migration and on-call.",
      questions: [{ question: "Tell me about a migration you led", status: "answered" }, { question: "How do you handle on-call?", status: "partial" }],
      promises: ["Send the GitHub link"],
      interviewer_focus: ["Reliability", "Ownership"],
    },
    followups: {
      groups: [
        { title: "Team and role", questions: ["How is on-call organised?", "What does success look like in 6 months?"] },
        { title: "Tech", questions: ["What's the biggest tech debt right now?"] },
      ],
    },
    clarify: { questions: [{ question: "How many users?", why: "Sets the scale" }, { question: "Read-heavy or write-heavy?", why: "Changes the storage choice" }] },
  }

  const api = {
    getPlatform: () => "darwin",
    getConfig: async () => ({ ...config }),
    updateConfig: async (u) => {
      log("updateConfig", u)
      config = { ...config, ...u }
      return config
    },
    openLink: (u) => log("openLink", u),
    quitApp: async () => log("quitApp"),
    updateContentDimensions: async (size) => log("updateContentDimensions", size),
    setLivePanelSize: (s) => log("setLivePanelSize", s),
    livePrepare: async () => ({ ok: true, platform: "darwin" }),
    liveStart: async (s) => (log("liveStart", s), set({ active: true }), { ok: true }),
    liveStop: async () => (log("liveStop"), set({ active: false }), { ok: true }),
    liveClear: async () => (log("liveClear"), set({ lines: [], answer: idle(), deep: idle(), panel: { kind: null, status: "idle" } }), { ok: true }),
    liveGetState: async () => JSON.parse(JSON.stringify(live)),
    liveRefresh: async () => JSON.parse(JSON.stringify(live)),
    liveSendAudio: () => {},
    onLiveState: on("state"),
    onLiveToggle: on("toggle"),
    onLiveAnswerShortcut: on("answer"),
    onLiveDeepShortcut: on("deep"),
    onLiveChatShortcut: on("chat"),
    liveAnswer: async () => {
      log("liveAnswer")
      set({ answer: { text: "", status: "thinking" } })
      await sleep(20)
      set({
        answer: {
          text: "**Short answer:** I led the Postgres migration.\n- Dual writes for two weeks\n- Cut latency by 40%\n» Я руководил миграцией на Postgres.",
          status: "done",
          answerId: `ans_${++n}`,
          mode: "behavioral",
          screen: true,
        },
        mode: { ...live.mode, current: "behavioral", confident: true },
      })
      return { ok: true }
    },
    liveDeep: async (extra) => {
      log("liveDeep", extra)
      // Long enough for a test to see each stage on a busy machine.
      set({ deep: { text: "", status: "thinking", stage: "thinking" } })
      await sleep(300)
      set({ deep: { text: "", status: "thinking", stage: "searching the web" } })
      await sleep(600)
      set({ deep: { text: "Consistent hashing with virtual nodes.", status: "done", answerId: `ans_${++n}`, sources: [{ title: "Consistent hashing", url: "https://example.com/ch" }] } })
      return { ok: true }
    },
    liveDeepCancel: async () => (log("liveDeepCancel"), set({ deep: idle() }), { ok: true }),
    liveAction: async (kind) => {
      log("liveAction", kind)
      set({ panel: { kind, status: "loading" }, hints: { clarify: kind === "clarify" ? false : live.hints.clarify } })
      await sleep(20)
      set({ panel: { kind, status: "done", result: RESULTS[kind], answerId: `ans_${++n}` } })
      return { ok: true }
    },
    livePanelClose: async () => (log("livePanelClose"), set({ panel: { kind: null, status: "idle" } }), { ok: true }),
    liveChatSend: async (text) => {
      log("liveChatSend", text)
      if (text.startsWith("/recap")) return api.liveAction("recap")
      const messages = [...live.chat.messages, { role: "user", content: text, display: text, status: "done" }]
      set({ chat: { messages: [...messages, { role: "assistant", content: "", status: "streaming" }], busy: true } })
      await sleep(20)
      set({ chat: { messages: [...messages, { role: "assistant", content: `Reply to: ${text}\n» Ответ`, status: "done", answerId: `ans_${++n}` }], busy: false } })
      return { ok: true }
    },
    liveChatClear: async () => (log("liveChatClear"), set({ chat: { messages: [], busy: false } }), { ok: true }),
    liveFeedback: async (target, rating) => {
      log("liveFeedback", target, rating)
      if (target === "answer" || target === "deep") set({ [target]: { ...live[target], rating } })
      return { ok: true }
    },
    liveSetMode: async (id) => {
      log("liveSetMode", id)
      set({ mode: id === "auto" ? { ...live.mode, auto: true, pinned: "auto" } : { current: id, auto: false, confident: true, pinned: id } })
      return { ok: true }
    },
    liveSelectRegion: async () => (log("liveSelectRegion"), set({ screenRegion: true }), { ok: true }),
    liveClearRegion: async () => (log("liveClearRegion"), set({ screenRegion: false }), { ok: true }),

    prepList: async () => ({ ok: true, packs: packs.map((p) => ({ id: p.id, name: p.name, updatedAt: p.updatedAt, stories: p.stories.length })), active: config.activePrepPack }),
    prepGet: async (id) => {
      const p = packs.find((x) => x.id === id)
      return p ? { ok: true, pack: JSON.parse(JSON.stringify(p)) } : { ok: false, error: "Prep pack not found." }
    },
    prepPickFiles: async () => (log("prepPickFiles"), { ok: true, files: [{ name: "cv.pdf", size: 120000, path: "/home/me/cv.pdf" }] }),
    prepCreate: async (input) => {
      log("prepCreate", input)
      await sleep(30)
      if (window.__fake.prepError) return { ok: false, error: window.__fake.prepError }
      const pack = {
        id: `p${packs.length + 1}`,
        name: input.name,
        createdAt: Date.now(),
        updatedAt: Date.now(),
        files: input.files.map((f) => ({ name: f.name, kind: f.name.endsWith(".pdf") ? "pdf" : "text" })),
        job: input.job,
        notes: input.notes,
        resumeText: "Jane Doe",
        stories: [
          { id: "s1", title: "Postgres migration", competency: "Ownership", situation: "Slow MySQL", task: "Migrate", action: "Dual writes", result: "40% faster" },
          { id: "s2", title: "Release conflict", competency: "Conflict", situation: "PM wanted to ship early", task: "Agree a date", action: "Showed data", result: "No incidents" },
        ],
        likelyQuestions: ["Tell me about a migration you led."],
        gaps: ["No Kubernetes experience"],
      }
      packs.push(pack)
      return { ok: true, pack }
    },
    prepUpdate: async (id, patch) => {
      log("prepUpdate", id, patch)
      const p = packs.find((x) => x.id === id)
      Object.assign(p, patch, { updatedAt: Date.now() })
      return { ok: true, pack: JSON.parse(JSON.stringify(p)) }
    },
    prepDelete: async (id) => {
      log("prepDelete", id)
      packs.splice(packs.findIndex((x) => x.id === id), 1)
      if (config.activePrepPack === id) config.activePrepPack = ""
      return { ok: true }
    },
    prepSetActive: async (id) => {
      log("prepSetActive", id)
      config.activePrepPack = id
      const p = packs.find((x) => x.id === id)
      set({ prepPack: p ? { id: p.id, name: p.name } : null })
      return { ok: true, active: id }
    },

    historyList: async () => {
      const list = sessions.map((s) => ({ id: s.id, startedAt: s.startedAt, endedAt: s.endedAt, title: s.title, questions: s.metrics.questions_asked, debriefStatus: s.debriefStatus, avgScore: s.avgScore ?? null }))
      const progress = list.filter((s) => s.avgScore !== null).map((s) => ({ id: s.id, startedAt: s.startedAt, avgScore: s.avgScore })).reverse()
      return { ok: true, sessions: list, progress, encrypted: true }
    },
    historyGet: async (id) => {
      const s = sessions.find((x) => x.id === id)
      return s ? { ok: true, session: JSON.parse(JSON.stringify(s)) } : { ok: false, error: "That interview is no longer saved." }
    },
    historyDelete: async (id) => (log("historyDelete", id), sessions.splice(sessions.findIndex((x) => x.id === id), 1), { ok: true }),
    historyDeleteAll: async () => (log("historyDeleteAll"), sessions.splice(0), { ok: true }),
    historyExport: async (id) => (log("historyExport", id), { ok: true, path: "/home/me/interview.md" }),
    historyDebrief: async (id) => {
      log("historyDebrief", id)
      await sleep(30)
      const s = sessions.find((x) => x.id === id)
      s.debrief = window.__fake.DEBRIEF
      s.debriefStatus = "done"
      s.avgScore = 3.7
      return { ok: true }
    },
    historyShare: async (id) => {
      log("historyShare", id)
      sessions.find((x) => x.id === id).shared = true
      return { ok: true }
    },
  }

  // Keyboard shortcuts: the real rules (electron/shortcutConfig.ts, installed by the test bundle as
  // window.__shortcutLogic) over an in-memory "config", like the main process does.
  let savedShortcuts = {}
  const shortcutListeners = new Set()
  let shortcutsPaused = false
  const shortcutList = () => {
    const L = window.__shortcutLogic
    const keys = L.resolveShortcuts(savedShortcuts, "linux")
    return {
      platform: "linux",
      paused: shortcutsPaused,
      items: L.SHORTCUT_ACTIONS.map((a) => ({
        id: a.id,
        label: a.label,
        description: a.description,
        group: a.group,
        accelerator: keys[a.id],
        default: a.default,
        state: !keys[a.id] ? "off" : window.__fake.takenKeys.includes(keys[a.id]) ? "taken" : "ok",
        warning: keys[a.id] ? L.checkShortcut(keys[a.id], "linux").warning : undefined,
        problem: window.__fake.takenKeys.includes(keys[a.id])
          ? window.__shortcutNotes.takenNote(keys[a.id], "win32", window.__fake.running)
          : undefined,
      })),
    }
  }
  const shortcutChanged = () => shortcutListeners.forEach((cb) => cb(shortcutList()))
  Object.assign(api, {
    getShortcuts: async () => shortcutList(),
    setShortcut: async (id, accelerator) => {
      log("setShortcut", id, accelerator)
      const L = window.__shortcutLogic
      const r = L.setShortcut(savedShortcuts, id, accelerator, "linux")
      if (r.ok) savedShortcuts = L.overridesFrom(r.resolved)
      shortcutsPaused = false
      shortcutChanged()
      return { ok: r.ok, error: r.error, warning: r.warning, list: shortcutList() }
    },
    resetShortcuts: async () => {
      log("resetShortcuts")
      savedShortcuts = {}
      shortcutChanged()
      return shortcutList()
    },
    pauseShortcuts: async () => {
      log("pauseShortcuts")
      shortcutsPaused = true
      return true
    },
    resumeShortcuts: async () => {
      log("resumeShortcuts")
      shortcutsPaused = false
      return true
    },
    onShortcutsChanged: (cb) => {
      shortcutListeners.add(cb)
      return () => shortcutListeners.delete(cb)
    },
    getAccount: async () => ({
      ok: true,
      account: {
        email: "member@legion.test",
        default_provider: "gemini",
        providers: [
          { id: "gemini", name: "Gemini", models: ["gemini-3.8-flash"] },
          { id: "openai", name: "OpenAI", models: ["gpt-5.6-terra", "gpt-5.6-sol"] },
        ],
        usage_today: 3,
        daily_limit: 150,
        level: { id: "legionary", name: "Legionary" },
        allowance: { tokens_used: 1200000, tokens_limit: 5000000, renews_on: "2026-12-01" },
        credits: { available: 500, pending: 500, pending_until: 1765584000, expiring_soon: 0, expiring_at: null },
        invite: { url: "https://wallet.example/r/ABCD2345", friend_credits: 500, referrer_credits: 500, hold_days: 14, joined: 1, pending: 1 },
        live: { enabled: true, sessions_today: 1, sessions_limit: 20 },
        features,
      },
    }),
    getLegionLinks: async () => ({ joinUrl: "https://legion.test/join", sourceUrl: "https://legion.test/source", version: "9.9.9", helpUrl: "https://legion.test/help", privacyUrl: "https://legion.test/privacy", termsUrl: "https://legion.test/terms" }),
    logout: async () => log("logout"),
    openLink: async (url) => log("openLink", url),
    openSettings: async () => log("openSettings"),
    solveScreen: async () => log("solveScreen"),
    openLog: async () => (log("openLog"), { ok: true, path: "C:/logs/main.log" }),
    copyLog: async () => (log("copyLog"), { ok: true, lines: 120, path: "C:/logs/main.log" }),
    closeSettings: async () => log("closeSettings"),
    minimizeWindow: async () => log("minimizeWindow"),
    onSolutionPartial: () => () => {},
  })

  // Look (colour scheme and transparency), with the same rules as the main process.
  let look = { theme: "system", transparency: 0.05 }
  let osDark = true
  const lookListeners = new Set()
  const appearance = () => ({ ...look, resolved: look.theme === "system" ? (osDark ? "dark" : "light") : look.theme })
  const broadcastLook = () => lookListeners.forEach((cb) => cb(appearance()))
  Object.assign(api, {
    getAppearance: async () => appearance(),
    setAppearance: async (patch) => {
      log("setAppearance", patch)
      if (["system", "dark", "light", "contrast"].includes(patch?.theme)) look.theme = patch.theme
      if (typeof patch?.transparency === "number") look.transparency = Math.round(Math.min(0.35, Math.max(0, Math.round(patch.transparency / 0.05) * 0.05)) * 100) / 100
      broadcastLook()
      return appearance()
    },
    onAppearanceChanged: (cb) => {
      lookListeners.add(cb)
      return () => lookListeners.delete(cb)
    },
  })

  // App updates
  let update = { state: "none" }
  const updateListeners = new Set()
  Object.assign(api, {
    getUpdateStatus: async () => update,
    installUpdate: async () => log("installUpdate"),
    openUpdateDownload: async () => (log("openUpdateDownload"), { success: true }),
    onUpdateStatus: (cb) => {
      updateListeners.add(cb)
      return () => updateListeners.delete(cb)
    },
  })

  window.electronAPI = api
  window.__fake = {
    setUpdate: (s) => {
      update = s
      updateListeners.forEach((cb) => cb(s))
    },
    /** The computer switching between dark and light. */
    setOsDark: (dark) => {
      osDark = dark
      if (look.theme === "system") broadcastLook()
    },
    look: () => appearance(),
    takenKeys: [],
    running: ["chrome.exe", "ShareX.exe"],
    savedShortcuts: () => savedShortcuts,
    calls,
    set,
    get: () => live,
    config: () => config,
    packs,
    sessions,
    fire: (kind) => listeners[kind].forEach((cb) => cb()),
    callsOf: (name) => calls.filter((c) => c[0] === name).map((c) => c.slice(1)),
    prepError: null,
    DEBRIEF: {
      questions: [
        { question: "Tell me about yourself", answer_summary: "Backend engineer, 5 years", scores: { structure: 4, relevance: 5, depth: 3 }, better_answer: "Lead with the payments migration and its impact." },
        { question: "Why are you leaving?", answer_summary: "Growth", scores: { structure: 3, relevance: 4, depth: 3 }, better_answer: "Name the kind of problems you want next." },
      ],
      strengths: ["Calm and clear"],
      improvements: ["Give numbers for impact", "Shorter introduction", "Ask about the team"],
      thank_you_email: { subject: "Thank you for today", body: "Hi Maria,\n\nThank you for the conversation today." },
      next_steps: ["Send the thank-you email today"],
    },
  }
  // Clipboard in a test page may be blocked; keep a copy for the tests.
  try {
    Object.defineProperty(navigator, "clipboard", { value: { writeText: async (t) => ((window.__clipboard = t), undefined) }, configurable: true })
  } catch {}
  window.confirm = () => true
})()
