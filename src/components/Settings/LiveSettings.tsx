// Live-mode settings added in the Legion edition: language help, screen, history.
import React from "react"
import type { LegionConfig, LegionFeature } from "../../types/legion"
import { listMicrophones, type Microphone } from "../../lib/live/devices"
import { SoundTest } from "./SoundTest"

export type LiveExtra = Pick<
  LegionConfig,
  | "liveNativeLanguage"
  | "livePlainEnglish"
  | "liveScreen"
  | "historyRetentionDays"
  | "autoDebrief"
  | "liveInterviewLanguage"
  | "liveMicDeviceId"
> & { hasRegion: boolean }

export const liveExtraFrom = (c: Partial<LegionConfig>): LiveExtra => ({
  liveNativeLanguage: c.liveNativeLanguage || "",
  livePlainEnglish: !!c.livePlainEnglish,
  liveScreen: c.liveScreen === "always" || c.liveScreen === "never" ? c.liveScreen : "smart",
  historyRetentionDays: typeof c.historyRetentionDays === "number" ? c.historyRetentionDays : 90,
  autoDebrief: c.autoDebrief !== false,
  liveInterviewLanguage: c.liveInterviewLanguage || "en",
  liveMicDeviceId: c.liveMicDeviceId || "",
  hasRegion: !!c.liveRegion,
})

/** Languages the transcription is told to expect. English is the default; "auto" lets it detect. */
export const INTERVIEW_LANGUAGES: { code: string; name: string }[] = [
  { code: "en", name: "English" },
  { code: "auto", name: "Detect automatically" },
  { code: "de", name: "German" },
  { code: "es", name: "Spanish" },
  { code: "fr", name: "French" },
  { code: "it", name: "Italian" },
  { code: "pt", name: "Portuguese" },
  { code: "nl", name: "Dutch" },
  { code: "pl", name: "Polish" },
  { code: "cs", name: "Czech" },
  { code: "uk", name: "Ukrainian" },
  { code: "ru", name: "Russian" },
  { code: "tr", name: "Turkish" },
]

function MicPicker({ value, onChange }: { value: string; onChange: (id: string) => void }) {
  const [mics, setMics] = React.useState<Microphone[]>([])
  const [named, setNamed] = React.useState(true)
  const load = React.useCallback(async (askPermission: boolean) => {
    if (askPermission) await window.electronAPI.livePrepare({ mic: true }).catch(() => undefined)
    const list = await listMicrophones(askPermission).catch(() => [])
    setMics(list)
    setNamed(list.every((m) => !/^Microphone \d+$/.test(m.label)))
  }, [])
  React.useEffect(() => {
    void load(false)
  }, [load])
  const missing = value && mics.length > 0 && !mics.some((m) => m.id === value)
  return (
    <div>
      <p className="mb-1 text-white/80">Microphone</p>
      <div className="flex items-center gap-2">
        <select
          value={missing ? "" : value}
          onChange={(e) => onChange(e.target.value)}
          aria-label="Microphone"
          className="w-full rounded border border-white/10 bg-black/50 p-2 text-xs text-white"
        >
          <option value="">Default microphone</option>
          {mics.map((m) => (
            <option key={m.id} value={m.id}>
              {m.label}
            </option>
          ))}
        </select>
        {!named && (
          <button type="button" className="shrink-0 rounded px-2 py-1 text-[11px] text-white/60 hover:bg-white/10" onClick={() => void load(true)}>
            Show names
          </button>
        )}
      </div>
      {missing && <p className="mt-1 text-amber-200/90">The microphone you picked isn't connected; the default one will be used.</p>}
    </div>
  )
}

const LANGUAGES = [
  "Russian", "Ukrainian", "Belarusian", "Kazakh", "Uzbek", "Polish", "Czech", "German", "Spanish", "Portuguese",
  "French", "Italian", "Turkish", "Arabic", "Hindi", "Chinese",
]

/**
 * "Translation line": answers are in English; this adds one short line in the member's own language under each,
 * so they can check the meaning at a glance. Off by default.
 */
function NativeLanguage({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const known = value === "" || LANGUAGES.includes(value)
  const [other, setOther] = React.useState(!known)
  const selectValue = other ? "__other" : value
  return (
    <div>
      <p className="mb-1 text-white/80">Translation line under answers</p>
      <select
        value={selectValue}
        onChange={(e) => {
          const v = e.target.value
          if (v === "__other") {
            setOther(true)
            onChange("")
          } else {
            setOther(false)
            onChange(v)
          }
        }}
        aria-label="Translation line under answers"
        className="w-full rounded border border-white/10 bg-black/50 p-2 text-xs text-white"
      >
        <option value="">Off: answers in English only</option>
        {LANGUAGES.map((l) => (
          <option key={l} value={l}>
            {l}
          </option>
        ))}
        <option value="__other">Another language...</option>
      </select>
      {other && (
        <input
          value={value}
          maxLength={40}
          onChange={(e) => onChange(e.target.value)}
          placeholder="Type the language, e.g. Georgian"
          aria-label="Other language"
          className="mt-1.5 w-full rounded border border-white/10 bg-black/50 p-2 text-xs text-white"
        />
      )}
      <p className="mt-1 text-white/40">
        Answers stay in English (that's what you say out loud). This adds one short line in your language under each, so
        you can check the meaning at a glance.
      </p>
    </div>
  )
}

const RETENTION: { value: number; label: string }[] = [
  { value: 30, label: "30 days" },
  { value: 90, label: "90 days" },
  { value: 365, label: "1 year" },
  { value: 0, label: "Forever" },
  { value: -1, label: "Don't save interviews" },
]

export function LiveSettings({
  value,
  onChange,
  features,
}: {
  value: LiveExtra
  onChange: (v: LiveExtra) => void
  features: Partial<Record<LegionFeature, boolean>>
}) {
  const set = <K extends keyof LiveExtra>(k: K, v: LiveExtra[K]) => onChange({ ...value, [k]: v })
  const api = window.electronAPI
  return (
    <div className="space-y-3 text-xs" data-testid="live-settings">
      <div>
        <p className="mb-1 text-white/80">Interview language</p>
        <select
          value={value.liveInterviewLanguage}
          onChange={(e) => set("liveInterviewLanguage", e.target.value)}
          aria-label="Interview language"
          className="w-full rounded border border-white/10 bg-black/50 p-2 text-xs text-white"
        >
          {INTERVIEW_LANGUAGES.map((l) => (
            <option key={l.code} value={l.code}>
              {l.name}
            </option>
          ))}
        </select>
        <p className="mt-1 text-white/40">The language people speak in the interview. Picking it makes the transcript more accurate than detecting it.</p>
      </div>

      <MicPicker value={value.liveMicDeviceId} onChange={(id) => set("liveMicDeviceId", id)} />
      <SoundTest micDeviceId={value.liveMicDeviceId} />

      <NativeLanguage value={value.liveNativeLanguage} onChange={(v) => set("liveNativeLanguage", v)} />

      <label className="flex cursor-pointer items-start gap-2">
        <input type="checkbox" className="mt-0.5" checked={value.livePlainEnglish} onChange={(e) => set("livePlainEnglish", e.target.checked)} />
        <span className="text-white/80">
          Simple English
          <span className="block text-white/40">Short sentences and common words that are easy to say out loud.</span>
        </span>
      </label>

      {features.screen && (
        <div>
          <p className="mb-1 text-white/80">Use my screen in answers</p>
          <select
            value={value.liveScreen}
            onChange={(e) => set("liveScreen", e.target.value as LiveExtra["liveScreen"])}
            aria-label="Use my screen in answers"
            className="w-full rounded border border-white/10 bg-black/50 p-2 text-xs text-white"
          >
            <option value="smart">When it changes or the interviewer points at it (recommended)</option>
            <option value="always">With every answer</option>
            <option value="never">Never</option>
          </select>
          {value.liveScreen !== "never" && (
            <div className="mt-1.5 flex items-center gap-2">
              <button
                type="button"
                className="rounded border border-white/15 px-2 py-1 text-[11px] hover:bg-white/10"
                onClick={async () => {
                  const r = await api.liveSelectRegion()
                  if (r.ok) set("hasRegion", true)
                }}
              >
                {value.hasRegion ? "Change watched area" : "Watch only part of the screen..."}
              </button>
              {value.hasRegion && (
                <button
                  type="button"
                  className="rounded px-2 py-1 text-[11px] text-white/60 hover:bg-white/10"
                  onClick={async () => {
                    await api.liveClearRegion()
                    set("hasRegion", false)
                  }}
                >
                  Use the whole screen
                </button>
              )}
            </div>
          )}
        </div>
      )}

      <div>
        <p className="mb-1 text-white/80">Keep saved interviews for</p>
        <select
          value={String(value.historyRetentionDays)}
          onChange={(e) => set("historyRetentionDays", Number(e.target.value))}
          aria-label="Keep saved interviews for"
          className="w-full rounded border border-white/10 bg-black/50 p-2 text-xs text-white"
        >
          {RETENTION.map((r) => (
            <option key={r.value} value={r.value}>
              {r.label}
            </option>
          ))}
        </select>
        <p className="mt-1 text-white/40">Interviews are saved encrypted on this computer only.</p>
      </div>

      {features.debrief && value.historyRetentionDays !== -1 && (
        <label className="flex cursor-pointer items-start gap-2">
          <input type="checkbox" className="mt-0.5" checked={value.autoDebrief} onChange={(e) => set("autoDebrief", e.target.checked)} />
          <span className="text-white/80">Write a debrief when I stop live mode</span>
        </label>
      )}
    </div>
  )
}
