// Checks that the app hears both sides before an interview: the call audio and the microphone.
import React from "react"
import { AudioCapture, type LiveSource } from "../../lib/live/audioCapture"

const HEARD = 0.004 // level above room noise
const TEST_SECONDS = 20

type Status = { level: number; heard: boolean; error: string | null; on: boolean }
const idle = (): Record<LiveSource, Status> => ({
  system: { level: 0, heard: false, error: null, on: false },
  mic: { level: 0, heard: false, error: null, on: false },
})

function Meter({ value }: { value: number }) {
  const pct = Math.min(100, Math.round(Math.sqrt(value) * 220))
  return (
    <span className="inline-block h-2 w-full overflow-hidden rounded bg-white/10" role="meter" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
      <span className="block h-full bg-green-400/80 transition-[width] duration-100" style={{ width: `${pct}%` }} />
    </span>
  )
}

export function SoundTest({ micDeviceId }: { micDeviceId: string }) {
  const [running, setRunning] = React.useState(false)
  const [status, setStatus] = React.useState(idle)
  const [secondsLeft, setSecondsLeft] = React.useState(0)
  const levels = React.useRef<Record<LiveSource, number>>({ system: 0, mic: 0 })
  const captureRef = React.useRef<AudioCapture | null>(null)

  const stop = React.useCallback(() => {
    captureRef.current?.stop()
    captureRef.current = null
    levels.current = { system: 0, mic: 0 }
    setRunning(false)
    setStatus((s) => ({ system: { ...s.system, level: 0, on: false }, mic: { ...s.mic, level: 0, on: false } }))
  }, [])

  React.useEffect(() => stop, [stop])

  React.useEffect(() => {
    if (!running) return
    const tick = setInterval(() => {
      setStatus((s) => {
        const next = { ...s }
        for (const src of ["system", "mic"] as LiveSource[]) {
          const level = levels.current[src]
          next[src] = { ...s[src], level, heard: s[src].heard || (s[src].on && level > HEARD) }
        }
        return next
      })
    }, 100)
    const countdown = setInterval(() => setSecondsLeft((n) => n - 1), 1000)
    return () => {
      clearInterval(tick)
      clearInterval(countdown)
    }
  }, [running])

  React.useEffect(() => {
    if (running && secondsLeft <= 0) stop()
  }, [running, secondsLeft, stop])

  const start = async () => {
    const api = window.electronAPI
    levels.current = { system: 0, mic: 0 }
    const next = idle()
    await api.livePrepare({ mic: true }).catch(() => undefined)
    const capture = new AudioCapture(
      () => undefined, // nothing is sent anywhere during a test
      (src, level) => (levels.current[src] = level),
      () => undefined
    )
    // Both at once, so a slow permission prompt for one doesn't hold up the other.
    const [sys, mic] = await Promise.allSettled([capture.startSystem(api.getPlatform()), capture.startMic(micDeviceId || undefined)])
    if (sys.status === "fulfilled") next.system.on = true
    else next.system.error = sys.reason instanceof Error ? sys.reason.message : String(sys.reason)
    if (mic.status === "fulfilled") {
      next.mic.on = true
      if (mic.value) next.mic.error = "The chosen microphone isn't connected; testing the default one."
    } else {
      next.mic.error = "Couldn't open the microphone. Check that the app may use it in your system's privacy settings."
    }
    captureRef.current = capture
    setStatus(next)
    setSecondsLeft(TEST_SECONDS)
    setRunning(true)
  }

  const row = (src: LiveSource, title: string, waiting: string, ok: string) => {
    const s = status[src]
    return (
      <div className="space-y-1" data-testid={`sound-${src}`}>
        <div className="flex items-center gap-2">
          <span className="w-36 shrink-0 text-white/80">{title}</span>
          <Meter value={s.level} />
        </div>
        {s.error && !s.on ? (
          <p className="text-amber-200/90">{s.error}</p>
        ) : s.heard ? (
          <p className="text-green-300">✓ {ok}</p>
        ) : running ? (
          <p className="text-white/50">{waiting}</p>
        ) : null}
        {s.error && s.on && <p className="text-amber-200/90">{s.error}</p>}
      </div>
    )
  }

  return (
    <div className="space-y-2 rounded border border-white/10 p-2" data-testid="sound-test">
      <div className="flex items-center gap-2">
        <span className="text-white/80">Sound check</span>
        <button
          type="button"
          onClick={() => (running ? stop() : void start())}
          className="ml-auto rounded border border-white/15 px-2 py-1 text-[11px] hover:bg-white/10"
        >
          {running ? `Stop (${secondsLeft}s)` : "Test sound"}
        </button>
      </div>
      {row("system", "Call audio", "Play a video or some music to check the call audio.", "Call audio is coming through.")}
      {row("mic", "Your microphone", "Say a few words.", "We can hear you.")}
    </div>
  )
}
