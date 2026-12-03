import React, { useCallback, useEffect, useRef, useState } from "react"
import { Maximize2, Mic, Minimize2, MonitorUp, MoreVertical, Move } from "lucide-react"
import { AudioCapture, LiveSource } from "../../lib/live/audioCapture"
import type { LiveState, PanelKind } from "../../types/legion"
import { useShortcuts } from "../../lib/useShortcuts"
import { measureContent } from "../../lib/measure"
import { ActionResult } from "./ActionResult"
import { AnswerCard } from "./AnswerCard"
import { ChatBox } from "./ChatBox"
import { HistoryDialog } from "./HistoryDialog"
import { Keys } from "./liveFormat"
import { ModeChip } from "./ModeChip"
import { PrepDialog } from "./PrepDialog"

const LABEL: Record<LiveSource, string> = { system: "Interviewer", mic: "You" }

/** Four little bars that rise with the loudest voice, like a sound meter. */
function LevelBars({ value }: { value: number }) {
  const v = Math.min(1, Math.sqrt(value) * 2.2)
  const shape = [0.55, 1, 0.75, 0.4]
  return (
    <span className="flex h-3.5 items-end gap-[2px]">
      {shape.map((k, i) => (
        <span
          key={i}
          className={`w-[2.5px] rounded-full transition-[height] duration-100 ${value > 0 ? "bg-green-400" : "bg-white/30"}`}
          style={{ height: `${Math.round(25 + 75 * Math.min(1, v * k + (value > 0 ? 0.15 : 0)))}%` }}
        />
      ))}
    </span>
  )
}

/** The newest words, cut into short phrases (about three words each) for the transcript chips. */
export function phrases(text: string, size = 3): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean)
  const out: string[] = []
  for (let i = 0; i < words.length; i += size) out.push(words.slice(i, i + size).join(" "))
  return out
}

/** The end of what's being said, cut at a word, so the newest words always fit on the bar. */
const tail = (t: string, max: number) => {
  if (t.length <= max) return t
  const cut = t.slice(-max)
  const space = cut.indexOf(" ")
  return `…${space > 0 && space < 16 ? cut.slice(space + 1) : cut}`
}

const small = "rounded-lg px-2 py-1 text-[11px] text-white/70 hover:bg-white/10 disabled:opacity-40"
const helper = "h-7 rounded-xl bg-white/[0.08] px-2.5 text-[11.5px] text-white/80 ring-1 ring-inset ring-white/[0.06] hover:bg-white/15 hover:text-white"

export const LivePanel: React.FC = () => {
  const api = window.electronAPI
  const [state, setState] = useState<LiveState | null>(null)
  const keys = useShortcuts()
  const [starting, setStarting] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [consent, setConsent] = useState(false)
  const [levels, setLevels] = useState<Record<LiveSource, number>>({ system: 0, mic: 0 })
  const [sheet, setSheet] = useState<null | { kind: "prep" } | { kind: "history"; id?: string }>(null)
  const [chatOpen, setChatOpen] = useState(false)
  const [transcriptOpen, setTranscriptOpen] = useState(false)
  // Show only the top bar (the transcript and answers come back with one click).
  const [collapsed, setCollapsed] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const menuRef = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    if (!menuOpen) return
    const onDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuOpen(false)
    }
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setMenuOpen(false)
    window.addEventListener("mousedown", onDown)
    window.addEventListener("keydown", onKey)
    return () => {
      window.removeEventListener("mousedown", onDown)
      window.removeEventListener("keydown", onKey)
    }
  }, [menuOpen])
  // Focus the ask box once it's on screen (it renders only after it's opened).
  const focusChat = useRef(false)
  const [, setFocusTick] = useState(0)
  useEffect(() => {
    if (!focusChat.current || !chatRef.current) return
    focusChat.current = false
    chatRef.current.focus()
  })
  const linesRef = useRef<LiveState["lines"]>([])
  const captureRef = useRef<AudioCapture | null>(null)
  const levelRef = useRef<Record<LiveSource, number>>({ system: 0, mic: 0 })
  const panelRef = useRef<HTMLDivElement>(null)
  const transcriptRef = useRef<HTMLDivElement>(null)
  const chatRef = useRef<HTMLInputElement | null>(null)
  const activeRef = useRef(false)

  const active = !!state?.active || !!captureRef.current
  activeRef.current = active
  const f = state?.features || {}

  // Live state pushed from the main process (and the member's features, fetched once).
  useEffect(() => {
    api.liveGetState().then(setState).catch(() => undefined)
    api.liveRefresh?.().then(setState).catch(() => undefined)
    return api.onLiveState((s: LiveState) => setState(s))
  }, [api])

  // Level meters: sample the latest values a few times per second
  useEffect(() => {
    const id = setInterval(() => setLevels({ ...levelRef.current }), 150)
    return () => clearInterval(id)
  }, [])

  const stopCapture = useCallback(() => {
    captureRef.current?.stop()
    captureRef.current = null
    levelRef.current = { system: 0, mic: 0 }
  }, [])

  const stop = useCallback(async () => {
    stopCapture()
    await api.liveStop()
  }, [api, stopCapture])

  const start = useCallback(async () => {
    if (starting) return
    setStarting(true)
    setNotice(null)
    const notices: string[] = []
    try {
      const config = await api.getConfig()
      // First Listen ever: say what is sent where, and that the other side may need to be told.
      if (!config.liveNoticeSeen) {
        setConsent(true)
        return
      }
      setConsent(false)
      const useMic = config.liveUseMic !== false
      const platform = api.getPlatform()
      await api.livePrepare({ mic: useMic })

      const capture = new AudioCapture(
        (source, pcm) => api.liveSendAudio(source, pcm),
        (source, level) => (levelRef.current[source] = level),
        (source) => setNotice(`${LABEL[source]} audio stopped. Turn live mode off and on again.`)
      )
      const sources: LiveSource[] = []
      try {
        await capture.startSystem(platform)
        sources.push("system")
      } catch (err) {
        notices.push(err instanceof Error ? err.message : String(err))
      }
      if (useMic) {
        try {
          const fellBack = await capture.startMic(config.liveMicDeviceId || undefined)
          if (fellBack) notices.push("Your chosen microphone isn't connected, so the default one is used.")
          sources.push("mic")
        } catch {
          notices.push("Couldn't use the microphone. Check microphone permission for the app.")
        }
      }
      if (sources.length === 0) {
        capture.stop()
        setNotice(notices.join(" "))
        return
      }
      captureRef.current = capture
      const result = await api.liveStart(sources)
      if (!result.ok) {
        stopCapture()
        notices.push(result.error || "Couldn't start live mode.")
      }
      if (notices.length) setNotice(notices.join(" "))
    } catch (err) {
      stopCapture()
      setNotice(err instanceof Error ? err.message : String(err))
    } finally {
      setStarting(false)
    }
  }, [api, starting, stopCapture])

  // If the main process ends the session (error, logout), release the audio devices
  useEffect(() => {
    if (state && !state.active && captureRef.current && !starting) stopCapture()
  }, [state?.active, starting, stopCapture])

  /**
   * "Answer that", like Cluely's Ask AI: if something was said, answer the conversation (the screen is used too);
   * if nothing was said yet (or you're not listening), answer what's on the screen instead.
   */
  const answerThat = useCallback(() => {
    const heard = activeRef.current && linesRef.current.some((l) => l.text.trim())
    if (heard) void api.liveAnswer()
    else void api.solveScreen()
  }, [api])

  // Shortcuts: toggle, answer, smart answer, and focus the ask box
  useEffect(() => {
    const offs = [
      api.onLiveToggle(() => {
        if (activeRef.current) void stop()
        else void start()
      }),
      api.onLiveAnswerShortcut(() => answerThat()),
      api.onLiveDeepShortcut?.(() => void api.liveDeep()),
      api.onLiveChatShortcut?.(() => {
        focusChat.current = true
        setChatOpen(true)
        setFocusTick((n) => n + 1)
      }),
    ]
    return () => offs.forEach((off) => off?.())
  }, [api, start, stop, answerThat])

  // Release the microphone/loopback when the panel goes away (logout, reload)
  useEffect(() => {
    return () => {
      if (captureRef.current) {
        captureRef.current.stop()
        captureRef.current = null
        void api.liveStop()
      }
    }
  }, [api])

  // Keep the overlay window sized to fit this panel (and any open sheet)
  useEffect(() => {
    if (!panelRef.current) return
    const report = () => {
      const el = panelRef.current
      if (el) api.setLivePanelSize(measureContent(el))
    }
    report()
    const ro = new ResizeObserver(report)
    ro.observe(panelRef.current)
    // Menus (answer style, commands) open without changing the panel's own size.
    const mo = new MutationObserver(report)
    mo.observe(panelRef.current, { childList: true, subtree: true })
    return () => {
      ro.disconnect()
      mo.disconnect()
      api.setLivePanelSize({ width: 0, height: 0 })
    }
  }, [api])

  // Follow the newest transcript line
  useEffect(() => {
    const el = transcriptRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [state?.lines, transcriptOpen])

  const lines = state?.lines || []
  linesRef.current = lines
  const answer = state?.answer
  const deep = state?.deep
  const panel = state?.panel
  const chat = state?.chat
  const hasContent =
    lines.length > 0 ||
    (answer && answer.status !== "idle") ||
    (deep && deep.status !== "idle") ||
    !!panel?.kind ||
    (chat?.messages.length || 0) > 0
  const statusOf = (s: LiveSource) => state?.sources.find((x) => x.source === s)?.status
  const connecting = starting || state?.sources.some((s) => s.status === "connecting" || s.status === "reconnecting")
  const error = notice || (state && !state.active ? state.error : undefined)
  const modeName = (id?: string) => state?.playbooks.find((p) => p.id === id)?.name
  const action = (k: PanelKind) => void api.liveAction(k)
  const session = !active ? state?.session : null

  const openSheet = (next: { kind: "prep" } | { kind: "history" }) => {
    setMenuOpen(false)
    setSheet(sheet?.kind === next.kind ? null : next)
  }

  const sheets = (
    <>
      {sheet?.kind === "prep" && <PrepDialog onClose={() => setSheet(null)} />}
      {sheet?.kind === "history" && (
        <HistoryDialog onClose={() => setSheet(null)} openId={sheet.id} debriefFeature={!!f.debrief} shareFeature={!!f.debrief_share} />
      )}
    </>
  )

  const heardSomething = active && lines.some((l) => l.text.trim())
  const last = lines[lines.length - 1]
  const showChat = !!f.chat && !!chat && (chatOpen || chat.messages.length > 0)
  const wide = active || hasContent || !!error
  const showHelpers = active && lines.length > 0 && (f.actions || f.playbooks || state?.hints.clarify)
  const showAnswers =
    !!showHelpers || !!panel?.kind || (answer && answer.status !== "idle") || (deep && deep.status !== "idle") || showChat
  const live = (s: LiveSource) => statusOf(s)
  const loudest = Math.max(levels.system, levels.mic)

  // The look: a translucent frame with darker tiles inside it. Each action is a tile with its keys beside it.
  const frame = "rounded-2xl border border-white/10 bg-surface p-1 shadow-lg backdrop-blur-md"
  const tile =
    "flex h-8 items-center gap-2 whitespace-nowrap rounded-xl bg-white/[0.08] px-3 text-[12.5px] font-medium text-white/90 ring-1 ring-inset ring-white/[0.06] hover:bg-white/15 disabled:opacity-40 disabled:hover:bg-white/[0.08]"
  const iconTile = "flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-white/[0.08] text-white/80 ring-1 ring-inset ring-white/[0.06] hover:bg-white/15 hover:text-white"
  const menuRow = "flex w-full items-center justify-between gap-3 rounded-lg px-2.5 py-1.5 text-left hover:bg-white/10"
  const icon = "h-4 w-4"

  const sourceIcon = (src: LiveSource) => {
    const status = live(src)
    const Icon = src === "mic" ? Mic : MonitorUp
    return (
      <span key={src} className="relative flex h-8 w-8 items-center justify-center text-white/80" title={`${LABEL[src]}: ${status || "off"}`}>
        <Icon className={icon} size={16} strokeWidth={1.75} />
        {status && (
          <span
            className={`absolute right-1 top-1 h-2 w-2 rounded-full ring-2 ring-surface ${
              status === "live" ? "animate-pulse bg-red-500" : status === "error" || status === "stopped" ? "bg-white/40" : "bg-yellow-400"
            }`}
          />
        )}
      </span>
    )
  }

  // Interview-assistant style: one bar of actions, one bar with the words as they're said, then the answer.
  return (
    <div ref={panelRef} className="w-fit px-4 pt-3" data-testid="live-panel">
      <div className={`${wide ? "w-[664px]" : ""} space-y-1.5 text-xs text-white`}>
        <div className={`flex w-fit items-center gap-1 whitespace-nowrap ${frame}`} data-testid="live-bar">
          {active ? (
            <span className="flex items-center" data-testid="listening">
              {(["system", "mic"] as LiveSource[]).filter((src) => live(src)).map(sourceIcon)}
              <span className="sr-only">{connecting ? "Connecting..." : "Listening"}</span>
            </span>
          ) : (
            <button
              type="button"
              onClick={() => void start()}
              disabled={starting}
              className={tile}
              aria-label={`Listen ${keys.label("liveToggle")}`}
              title="Listen to the interviewer (call audio) and to you (microphone)"
            >
              <Mic className={icon} size={16} strokeWidth={1.75} />
              <span>{starting ? "Starting..." : "Listen"}</span>
              <Keys parts={keys.parts("liveToggle")} />
            </button>
          )}
          <button
            type="button"
            onClick={answerThat}
            className={tile}
            aria-label={`Answer that ${keys.label("liveAnswer")}`}
            title={
              heardSomething
                ? "Suggest what to say next in the conversation (uses your screen too)"
                : "Nothing heard yet: answer what's on your screen (takes a screenshot)"
            }
          >
            Answer <Keys parts={keys.parts("liveAnswer")} />
          </button>
          {f.deep && (
            <button
              type="button"
              onClick={() => void api.liveDeep()}
              disabled={!heardSomething || deep?.status === "thinking" || deep?.status === "streaming"}
              className={tile}
              aria-label={`Smart ${keys.label("liveDeep")}`}
              title="Smart answer: thinks longer and can search the web"
            >
              Smart <Keys parts={keys.parts("liveDeep")} />
            </button>
          )}
          {f.chat && (
            <button
              type="button"
              aria-label="Type a question"
              aria-expanded={showChat}
              onClick={() => {
                if (!showChat) focusChat.current = true
                setChatOpen(!showChat)
                setCollapsed(false)
                setFocusTick((n) => n + 1)
              }}
              className={`${tile} ${showChat ? "ring-1 ring-white/25" : ""}`}
              title="Ask anything, or type / for commands"
            >
              Chat <Keys parts={keys.parts("liveChat")} />
            </button>
          )}
          <span className="w-1" />
          <span className={`${iconTile} drag-region cursor-move`} title="Drag to move. Or use the move shortcuts." aria-hidden="true">
            <Move className={icon} size={16} strokeWidth={1.75} />
          </span>
          <button
            type="button"
            className={iconTile}
            onClick={() => setCollapsed(!collapsed)}
            aria-label={collapsed ? "Show answers" : "Hide answers"}
            aria-pressed={collapsed}
            title={collapsed ? "Show the transcript and answers" : "Show only this bar"}
          >
            {collapsed ? <Maximize2 className={icon} size={16} strokeWidth={1.75} /> : <Minimize2 className={icon} size={16} strokeWidth={1.75} />}
          </button>
          <span className="relative" ref={menuRef}>
            <button
              type="button"
              className={`${iconTile} ${menuOpen ? "bg-white/15" : ""}`}
              onClick={() => setMenuOpen(!menuOpen)}
              aria-label="More"
              aria-haspopup="menu"
              aria-expanded={menuOpen}
            >
              <MoreVertical className={icon} size={16} strokeWidth={1.75} />
            </button>
            {menuOpen && (
              <div
                role="menu"
                aria-label="More"
                data-popup
                className="absolute right-0 top-full z-30 mt-2 w-60 space-y-0.5 rounded-xl border border-white/10 bg-surface p-1 text-[12px] text-white/90 shadow-lg backdrop-blur-md"
              >
                {f.prep && (
                  <button type="button" role="menuitem" className={menuRow} onClick={() => openSheet({ kind: "prep" })} title="Resume and job description for better answers">
                    <span className="truncate">Prep{state?.prepPack ? `: ${state.prepPack.name}` : ""}</span>
                  </button>
                )}
                <button type="button" role="menuitem" className={menuRow} onClick={() => openSheet({ kind: "history" })} title="Saved interviews and debriefs">
                  History
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className={menuRow}
                  onClick={() => {
                    setMenuOpen(false)
                    void api.openSettings?.()
                  }}
                >
                  Settings and shortcuts
                </button>
                <div className="my-0.5 border-t border-white/10" />
                <button
                  type="button"
                  role="menuitem"
                  className={menuRow}
                  onClick={() => void api.quitApp()}
                  aria-label={`Quit ${keys.label("quit")}`}
                >
                  <span>Quit the app</span>
                  <Keys parts={keys.parts("quit")} />
                </button>
              </div>
            )}
          </span>
          {active && (
            <button
              type="button"
              onClick={() => void stop()}
              className="flex h-8 items-center rounded-xl bg-red-500 px-4 text-[13px] font-semibold text-white hover:bg-red-600"
              style={{ color: "#fff" }}
              aria-label="Stop listening"
              title={`Stop listening and end the interview${keys.label("liveToggle") ? ` (${keys.label("liveToggle")})` : ""}`}
            >
              End
            </button>
          )}
        </div>

        {/* Live transcript: the newest words as small chips, both sides; the full transcript on request. */}
        {!collapsed && (active || lines.length > 0) && (
          <div className={`flex items-center gap-1 text-[12.5px] text-white ${frame}`} data-testid="ticker">
            <span className={`${iconTile} hover:bg-white/[0.08]`} title={active ? "Sound level" : "Not listening"} aria-hidden="true">
              <LevelBars value={active ? loudest : 0} />
            </span>
            <div className="flex h-8 min-w-0 flex-1 items-center gap-1.5 overflow-hidden rounded-xl bg-white/[0.05] px-1.5 ring-1 ring-inset ring-white/[0.06]">
              {last && (
                <span className={`shrink-0 pl-1 text-[11.5px] font-medium ${last.speaker === "me" ? "text-blue-300" : "text-amber-200/90"}`}>
                  {last.speaker === "me" ? "You" : "Interviewer"}:
                </span>
              )}
              <span className="flex min-w-0 flex-1 items-center gap-1 overflow-hidden" aria-live="polite">
                {last ? (
                  <span className="flex shrink-0 items-center gap-1" data-testid="ticker-words">
                    {phrases(tail(last.text, 56)).map((p, i) => (
                      <React.Fragment key={i}>
                        {i > 0 && " "}
                        <span className={`whitespace-nowrap rounded-lg bg-white/10 px-2 py-[3px] ${last.final ? "text-white/90" : "text-white/60"}`}>{p}</span>
                      </React.Fragment>
                    ))}
                  </span>
                ) : (
                  <span className="mr-auto truncate px-1 text-white/45">
                    {connecting ? "Connecting..." : "Listening. Words appear here as soon as you or the interviewer speak."}
                  </span>
                )}
              </span>
            </div>
            {lines.length > 0 && (
              <>
                <button type="button" className={tile} onClick={() => void api.liveClear()}>
                  Clear
                </button>
                <button
                  type="button"
                  className={iconTile}
                  aria-label={transcriptOpen ? "Hide transcript" : "Transcript"}
                  aria-expanded={transcriptOpen}
                  title={transcriptOpen ? "Hide the full transcript" : "Show the full transcript"}
                  onClick={() => setTranscriptOpen(!transcriptOpen)}
                >
                  {transcriptOpen ? <Minimize2 className={icon} size={16} strokeWidth={1.75} /> : <Maximize2 className={icon} size={16} strokeWidth={1.75} />}
                </button>
              </>
            )}
          </div>
        )}

        {!collapsed && transcriptOpen && lines.length > 0 && (
          <div className={frame}>
            <div ref={transcriptRef} className="max-h-[160px] space-y-1 overflow-y-auto rounded-xl bg-white/[0.05] px-3 py-2 text-[12.5px] leading-relaxed" data-testid="transcript">
              {lines.map((l) => (
                <div key={l.id} className={l.final ? "" : "opacity-70"}>
                  <span className={l.speaker === "me" ? "text-blue-300" : "text-amber-200/90"}>{l.speaker === "me" ? "You" : "Interviewer"}:</span>{" "}
                  <span className="text-white/90">{l.text}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {error && <div role="alert" className="rounded-xl border border-amber-500/40 bg-surface px-3 py-2 text-amber-200">{error}</div>}

        {consent && (
          <div role="dialog" aria-label="Before you listen" className="w-[560px] space-y-1.5 rounded-2xl border border-white/15 bg-surface p-3 text-[12px] leading-snug shadow-lg" data-testid="live-consent">
            <p className="font-medium text-white/90">Before you listen</p>
            <p className="text-white/80">
              Live mode sends the speech from your call, and from your microphone if it's on, to an AI service (Google or OpenAI) to turn it
              into text. Audio isn't saved. The transcript stays on this computer.
            </p>
            <p className="text-white/80">
              In many countries you have to tell the other people on the call, or ask them, before you transcribe it. Check the rules where you
              and they are.
            </p>
            <div className="flex items-center gap-2 pt-0.5">
              <button
                type="button"
                className="rounded-lg bg-white px-3 py-1 text-[11px] font-medium text-black hover:bg-white/90"
                onClick={async () => {
                  setConsent(false)
                  await api.updateConfig({ liveNoticeSeen: true })
                  void start()
                }}
              >
                Start listening
              </button>
              <button type="button" className={small} onClick={() => setConsent(false)}>
                Not now
              </button>
              <button
                type="button"
                className={`${small} ml-auto`}
                onClick={() => void api.getLegionLinks().then((l) => l.privacyUrl && api.openLink(l.privacyUrl))}
              >
                Privacy policy
              </button>
            </div>
          </div>
        )}

        {/* The answer area: quick help on top, then the answers and the chat, in one frame. */}
        {!collapsed && showAnswers && (
          <div className={`space-y-1 ${frame}`} data-testid="answers">
            {showHelpers && (
              <div className="flex flex-wrap items-center gap-1">
                {state?.hints.clarify && (
                  <button
                    type="button"
                    onClick={() => action("clarify")}
                    className="h-7 rounded-xl border border-sky-400/40 bg-sky-500/15 px-2.5 text-[11.5px] text-sky-100"
                    data-testid="clarify-hint"
                  >
                    Open design question: ask clarifying questions first →
                  </button>
                )}
                {f.actions && (
                  <>
                    <button type="button" className={helper} onClick={() => action("recap")}>
                      Recap
                    </button>
                    <button type="button" className={helper} onClick={() => action("followups")}>
                      Questions to ask them
                    </button>
                    <button type="button" className={helper} onClick={() => action("clarify")}>
                      Clarify
                    </button>
                  </>
                )}
                {f.playbooks && state && (
                  <span className="ml-auto">
                    <ModeChip mode={state.mode} playbooks={state.playbooks} onPick={(id) => void api.liveSetMode(id)} />
                  </span>
                )}
              </div>
            )}

            {panel?.kind && <ActionResult panel={panel} onClose={() => void api.livePanelClose()} onRate={(r) => void api.liveFeedback("panel", r)} />}

            {answer && answer.status !== "idle" && (
              <AnswerCard
                title="Suggested answer"
                testId="answer"
                block={answer}
                modeName={f.playbooks ? modeName(answer.mode) : undefined}
                onRate={(r) => void api.liveFeedback("answer", r)}
                onOpenLink={(u) => api.openLink(u)}
              />
            )}
            {deep && deep.status !== "idle" && (
              <AnswerCard
                title="Smart answer"
                testId="deep"
                block={deep}
                onRate={(r) => void api.liveFeedback("deep", r)}
                onCancel={() => void api.liveDeepCancel()}
                onOpenLink={(u) => api.openLink(u)}
              />
            )}

            {showChat && chat && (
              <div className="rounded-xl bg-white/[0.05] p-2">
                <ChatBox
                  messages={chat.messages}
                  busy={chat.busy}
                  inputRef={chatRef}
                  onSend={(t) => void api.liveChatSend(t)}
                  onClear={() => void api.liveChatClear()}
                  onRate={(i, r) => void api.liveFeedback({ chatIndex: i }, r)}
                />
              </div>
            )}
          </div>
        )}

        {(session || state?.prepPack) && (
          <div className="flex items-center gap-1 px-2 text-[11px] text-white/50">
            {session ? (
              <span data-testid="session-status" className="flex items-center gap-1.5">
                {session.debriefStatus === "running" && "Interview saved. Writing your debrief..."}
                {session.debriefStatus === "done" && "Your debrief is ready."}
                {session.debriefStatus === "none" && "Interview saved."}
                {session.debriefStatus === "error" && `Interview saved. Debrief failed: ${session.error}`}
                <button type="button" className="text-sky-300 hover:underline" onClick={() => setSheet({ kind: "history", id: session.id })}>
                  Open
                </button>
              </span>
            ) : (
              <span>Using prep pack: {state?.prepPack?.name}</span>
            )}
          </div>
        )}
      </div>
      {sheets}
    </div>
  )
}

export default LivePanel
