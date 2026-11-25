import React, { useCallback, useEffect, useRef, useState } from "react"
import { AudioCapture, LiveSource } from "../../lib/live/audioCapture"
import type { LiveState, PanelKind } from "../../types/legion"
import { useShortcuts } from "../../lib/useShortcuts"
import { measureContent } from "../../lib/measure"
import { ActionResult } from "./ActionResult"
import { AnswerCard } from "./AnswerCard"
import { ChatBox } from "./ChatBox"
import { HistoryDialog } from "./HistoryDialog"
import { Key } from "./liveFormat"
import { ModeChip } from "./ModeChip"
import { PrepDialog } from "./PrepDialog"

const LABEL: Record<LiveSource, string> = { system: "Interviewer", mic: "You" }

function Level({ value, small = false }: { value: number; small?: boolean }) {
  const pct = Math.min(100, Math.round(Math.sqrt(value) * 220))
  return (
    <span className={`inline-block h-1.5 ${small ? "w-6" : "w-10"} overflow-hidden rounded bg-white/10 align-middle`}>
      <span className="block h-full bg-green-400/80 transition-[width] duration-100" style={{ width: `${pct}%` }} />
    </span>
  )
}

const small = "rounded px-2 py-1 text-[11px] text-white/70 hover:bg-white/10 disabled:opacity-40"

export const LivePanel: React.FC = () => {
  const api = window.electronAPI
  const [state, setState] = useState<LiveState | null>(null)
  const keys = useShortcuts()
  const chips = (id: string) => keys.parts(id).map((k, i) => <Key key={i}>{k}</Key>)
  const [starting, setStarting] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [consent, setConsent] = useState(false)
  const [levels, setLevels] = useState<Record<LiveSource, number>>({ system: 0, mic: 0 })
  const [sheet, setSheet] = useState<null | { kind: "prep" } | { kind: "history"; id?: string }>(null)
  const [chatOpen, setChatOpen] = useState(false)
  const [transcriptOpen, setTranscriptOpen] = useState(false)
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
  const tail = (t: string) => (t.length > 120 ? `…${t.slice(-120)}` : t)
  const barButton = "flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-1 hover:bg-white/10 disabled:opacity-40"
  const showChat = !!f.chat && !!chat && (chatOpen || chat.messages.length > 0)
  const wide = active || hasContent || !!error

  // Cluely-style: one solid bar on top. Listen, Answer that, and the rest; the live transcript is a single line
  // under it, so it never covers the solution below.
  return (
    <div ref={panelRef} className="w-fit px-4 pt-3" data-testid="live-panel">
      <div className={`${wide ? "w-[620px]" : ""} space-y-1.5 text-xs text-white`}>
        <div className="flex w-fit items-center gap-0.5 whitespace-nowrap rounded-full border border-white/10 bg-surface p-1 text-[11px] shadow-lg" data-testid="live-bar">
          <button
            type="button"
            onClick={() => void (active ? stop() : start())}
            disabled={starting}
            className={`${barButton} ${active ? "text-white/90" : "text-white/80"}`}
            aria-label={active ? "Stop listening" : `Listen ${keys.label("liveToggle")}`}
            title={active ? `Stop listening (${keys.label("liveToggle")})` : "Listen to the interviewer (call audio) and to you (microphone)"}
          >
            <span className={`h-2 w-2 rounded-full ${active ? (connecting ? "bg-yellow-400" : "animate-pulse bg-green-400") : "bg-red-400/80"}`} />
            {active ? (
              <>
                <span>{connecting ? "Connecting..." : "Listening"}</span>
                {(["system", "mic"] as LiveSource[])
                  .filter((src) => statusOf(src))
                  .map((src) => (
                    <span key={src} className="flex items-center gap-1 text-white/50">
                      {src === "mic" ? "You" : "Them"} <Level value={levels[src]} small />
                    </span>
                  ))}
                <span className="text-white/40">· Stop</span>
              </>
            ) : (
              <>
                <span>{starting ? "Starting..." : "Listen"}</span>
                {chips("liveToggle")}
              </>
            )}
          </button>
          <button
            type="button"
            onClick={answerThat}
            className="flex items-center gap-1 whitespace-nowrap rounded-full bg-white px-3 py-1 font-medium text-black hover:bg-white/90"
            title={
              heardSomething
                ? "Suggest what to say next in the conversation (uses your screen too)"
                : "Nothing heard yet: answer what's on your screen (takes a screenshot)"
            }
          >
            Answer that <span className="font-normal text-black/50">{keys.label("liveAnswer")}</span>
          </button>
          {f.deep && (
            <button
              type="button"
              onClick={() => void api.liveDeep()}
              disabled={!heardSomething || deep?.status === "thinking" || deep?.status === "streaming"}
              className={barButton}
              title={`Smart answer: thinks longer and can search the web${keys.label("liveDeep") ? ` (${keys.label("liveDeep")})` : ""}`}
            >
              Smart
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
                setFocusTick((n) => n + 1)
              }}
              className={barButton}
              title={`Ask anything, or type / for commands${keys.label("liveChat") ? ` (${keys.label("liveChat")})` : ""}`}
            >
              Ask
            </button>
          )}
          {f.prep && (
            <button type="button" onClick={() => setSheet(sheet?.kind === "prep" ? null : { kind: "prep" })} className={barButton} title="Resume and job description for better answers">
              Prep{state?.prepPack ? `: ${state.prepPack.name}` : ""}
            </button>
          )}
          <button type="button" onClick={() => setSheet(sheet?.kind === "history" ? null : { kind: "history" })} className={barButton} title="Saved interviews and debriefs">
            History
          </button>
          <button
            type="button"
            onClick={() => void api.quitApp()}
            className={`${barButton} text-white/50`}
            aria-label={`Quit ${keys.label("quit")}`}
            title={`Quit the app${keys.label("quit") ? ` (${keys.label("quit")})` : ""}`}
          >
            ✕
          </button>
        </div>

        {/* Live transcript: one solid line with the newest words; the full transcript on request. */}
        {(active || lines.length > 0) && (
          <div className="flex items-center gap-2 rounded-md border border-white/10 bg-surface px-3 py-1 text-[11px] shadow-lg" data-testid="ticker">
            <span className="min-w-0 flex-1 truncate" aria-live="polite">
              {last ? (
                <>
                  <span className={last.speaker === "me" ? "text-blue-300" : "text-amber-200/90"}>{last.speaker === "me" ? "You" : "Interviewer"}:</span>{" "}
                  <span className={last.final ? "text-white/90" : "text-white/60"}>{tail(last.text)}</span>
                </>
              ) : (
                <span className="text-white/45">
                  {connecting ? "Connecting..." : "Listening. Words appear here as soon as you or the interviewer speak."}
                </span>
              )}
            </span>
            {lines.length > 0 && (
              <>
                <button type="button" className="shrink-0 text-white/45 hover:text-white/80" aria-expanded={transcriptOpen} onClick={() => setTranscriptOpen(!transcriptOpen)}>
                  {transcriptOpen ? "Hide transcript" : "Transcript"}
                </button>
                <button type="button" className="shrink-0 text-white/45 hover:text-white/80" onClick={() => void api.liveClear()}>
                  Clear
                </button>
              </>
            )}
          </div>
        )}

        {transcriptOpen && lines.length > 0 && (
          <div ref={transcriptRef} className="max-h-[140px] space-y-1 overflow-y-auto rounded-md border border-white/10 bg-surface p-2 pr-1" data-testid="transcript">
            {lines.map((l) => (
              <div key={l.id} className={l.final ? "" : "opacity-70"}>
                <span className={l.speaker === "me" ? "text-blue-300" : "text-amber-200/90"}>{l.speaker === "me" ? "You" : "Interviewer"}:</span>{" "}
                <span className="text-white/90">{l.text}</span>
              </div>
            ))}
          </div>
        )}

        {error && <div role="alert" className="rounded border border-amber-500/40 bg-surface p-2 text-amber-200">{error}</div>}

        {consent && (
          <div role="dialog" aria-label="Before you listen" className="w-[560px] space-y-1.5 rounded-lg border border-white/15 bg-surface p-3 text-[12px] leading-snug shadow-lg" data-testid="live-consent">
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
                className="rounded bg-white px-3 py-1 text-[11px] font-medium text-black hover:bg-white/90"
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

        {/* Helpers */}
        {active && lines.length > 0 && (f.actions || f.playbooks || state?.hints.clarify) && (
          <div className="flex flex-wrap items-center gap-1 rounded-md bg-surface px-1 py-0.5">
            {state?.hints.clarify && (
              <button
                type="button"
                onClick={() => action("clarify")}
                className="rounded border border-sky-400/40 bg-sky-500/15 px-2 py-0.5 text-[11px] text-sky-100"
                data-testid="clarify-hint"
              >
                Open design question: ask clarifying questions first →
              </button>
            )}
            {f.actions && (
              <>
                <span className="text-[10px] uppercase tracking-wide text-white/35">Quick help:</span>
                <button type="button" className={small} onClick={() => action("recap")}>
                  Recap
                </button>
                <button type="button" className={small} onClick={() => action("followups")}>
                  Questions to ask them
                </button>
                <button type="button" className={small} onClick={() => action("clarify")}>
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
          <div className="rounded-lg border border-white/10 bg-surface p-2 shadow-lg">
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

        {(session || state?.prepPack) && (
          <div className="flex items-center gap-1 px-1 text-[11px] text-white/50">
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
