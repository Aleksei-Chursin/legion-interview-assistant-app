// The Settings window: its own window (never on top of an answer), in tabs.
// Shortcut and look changes apply right away; everything else is saved with "Save".
import React, { useEffect, useState } from "react"
import type { LegionAccount, LegionCredits, LegionInvite, LegionProviderId } from "../../types/legion"
import { ShortcutSettings } from "./ShortcutSettings"
import { LiveSettings, liveExtraFrom, type LiveExtra } from "./LiveSettings"
import { AppearanceSettings } from "./AppearanceSettings"
import { UpdateLine } from "./UpdateLine"

type ModelKey = "solutionModel" | "debuggingModel"
type Tab = "shortcuts" | "live" | "ai" | "look" | "account"

const TABS: { id: Tab; label: string }[] = [
  { id: "shortcuts", label: "Shortcuts" },
  { id: "live", label: "Live mode" },
  { id: "ai", label: "AI models" },
  { id: "look", label: "Look" },
  { id: "account", label: "Account" },
]

const MODEL_CATEGORIES: { key: ModelKey; title: string; description: string }[] = [
  { key: "solutionModel", title: "Screenshot solutions", description: "Reads the screenshots and writes the solution in one go." },
  { key: "debuggingModel", title: "Debugging", description: "Reviews your own code from new screenshots after a solution." },
]

const card = "rounded-lg border border-white/10 bg-white/[0.03] p-4"
const choice = (on: boolean) =>
  `rounded-lg border p-2 text-left ${on ? "border-white/25 bg-white/10" : "border-white/5 bg-black/30 hover:bg-white/5"}`

const compact = (n: number) => (n >= 1e6 ? `${Math.round(n / 1e5) / 10}M` : n >= 1e3 ? `${Math.round(n / 1e3)}k` : String(n))

/** This month's AI tokens for the member's level, with when they renew. */
function Allowance({ allowance }: { allowance: NonNullable<LegionAccount["allowance"]> }) {
  const { tokens_used: used, tokens_limit: limit, renews_on } = allowance
  const share = limit > 0 ? Math.min(1, used / limit) : 1
  const renews = new Date(`${renews_on}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", timeZone: "UTC" })
  return (
    <div className="my-1 w-80" data-testid="allowance">
      <p className="text-white/70">
        AI this month: {compact(used)} of {compact(limit)} tokens · renews {renews}
      </p>
      <div className="mt-1 h-1.5 overflow-hidden rounded bg-white/10" aria-hidden>
        <div className={`h-full ${share >= 1 ? "bg-red-400" : share >= 0.8 ? "bg-amber-400" : "bg-green-400"}`} style={{ width: `${Math.round(share * 100)}%` }} />
      </div>
    </div>
  )
}

const day = (sec: number) => new Date(sec * 1000).toLocaleDateString("en-GB", { day: "numeric", month: "long", timeZone: "UTC" })

/** Legion Credits: used once the monthly allowance runs out. */
function Credits({ credits }: { credits: LegionCredits }) {
  return (
    <p className="text-white/70" data-testid="credits">
      Legion Credits: {credits.available.toLocaleString("en-US")}
      {credits.pending > 0 && credits.pending_until && (
        <span className="text-white/50"> · {credits.pending.toLocaleString("en-US")} unlock {day(credits.pending_until)}</span>
      )}
      {credits.expiring_soon > 0 && credits.expiring_at && (
        <span className="text-white/50"> · {credits.expiring_soon.toLocaleString("en-US")} expire {day(credits.expiring_at)}</span>
      )}
    </p>
  )
}

/** The member's invite link: a friend who joins the Legion with it gets credits, and so does the member. */
function Invite({ invite }: { invite: LegionInvite }) {
  const [copied, setCopied] = useState(false)
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(invite.url)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      setCopied(false)
    }
  }
  return (
    <div className={`${card} space-y-2`} data-testid="invite">
      <p className="text-sm font-medium">Invite a friend, you both get credits</p>
      <p className="text-white/50">
        When a friend joins the Legion with your link, they get {invite.friend_credits} Legion Credits and you get{" "}
        {invite.referrer_credits} ({invite.hold_days} days after they pay). Credits keep the AI going once your monthly allowance runs out.
      </p>
      <div className="flex gap-2">
        <input readOnly value={invite.url} onFocus={(e) => e.currentTarget.select()} className="min-w-0 flex-1 rounded border border-white/15 bg-black/30 px-2 py-1.5 text-white/90" aria-label="Your invite link" />
        <button type="button" onClick={() => void copy()} className="rounded border border-white/15 px-3 py-1.5 hover:bg-white/10">
          {copied ? "Copied" : "Copy link"}
        </button>
      </div>
      {invite.joined > 0 && (
        <p className="text-white/50">
          Friends joined: {invite.joined}
          {invite.pending > 0 ? ` · ${invite.pending} still unlocking` : ""}
        </p>
      )}
    </div>
  )
}

export function SettingsPanel() {
  const api = window.electronAPI
  const [tab, setTab] = useState<Tab>("shortcuts")
  const [account, setAccount] = useState<LegionAccount | null>(null)
  const [accountError, setAccountError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [status, setStatus] = useState<{ kind: "ok" | "error"; text: string } | null>(null)
  const [sourceUrl, setSourceUrl] = useState<string | null>(null)
  const [pages, setPages] = useState<{ help?: string; privacy?: string; terms?: string }>({})
  const [version, setVersion] = useState<string | null>(null)
  const [apiProvider, setApiProvider] = useState<LegionProviderId>("openai")
  const [models, setModels] = useState<Record<ModelKey, string>>({ solutionModel: "", debuggingModel: "" })
  const [liveUseMic, setLiveUseMic] = useState(true)
  const [liveAutoAnswer, setLiveAutoAnswer] = useState(true)
  const [liveProfile, setLiveProfile] = useState("")
  const [liveExtra, setLiveExtra] = useState<LiveExtra>(liveExtraFrom({}))

  useEffect(() => {
    api
      .getLegionLinks()
      .then((links: { sourceUrl: string; version?: string; helpUrl?: string; privacyUrl?: string; termsUrl?: string }) => {
        setSourceUrl(links.sourceUrl)
        setVersion(links.version || null)
        setPages({ help: links.helpUrl, privacy: links.privacyUrl, terms: links.termsUrl })
      })
      .catch(() => undefined)
    Promise.all([api.getConfig(), api.getAccount()])
      .then(([config, result]) => {
        setApiProvider(config.apiProvider || "openai")
        setModels({
          solutionModel: config.solutionModel || config.extractionModel || "",
          debuggingModel: config.debuggingModel || "",
        })
        setLiveUseMic(config.liveUseMic !== false)
        setLiveAutoAnswer(config.liveAutoAnswer !== false)
        setLiveProfile(config.liveProfile || "")
        setLiveExtra(liveExtraFrom(config))
        if (result.ok) setAccount(result.account)
        else setAccountError(result.error)
      })
      .catch(() => setStatus({ kind: "error", text: "Couldn't load the settings." }))
      .finally(() => setLoading(false))
  }, [api])

  const providers = account?.providers || []
  const currentProvider = providers.find((p) => p.id === apiProvider)
  // An empty or unknown saved model means "server default" = first in the list
  const modelValue = (key: ModelKey) =>
    currentProvider?.models.includes(models[key]) ? models[key] : currentProvider?.models[0] || ""

  const pickProvider = (id: LegionProviderId) => {
    setApiProvider(id)
    const first = providers.find((p) => p.id === id)?.models[0] || ""
    setModels({ solutionModel: first, debuggingModel: first })
  }

  const save = async () => {
    setSaving(true)
    setStatus(null)
    try {
      await api.updateConfig({
        apiProvider,
        extractionModel: modelValue("solutionModel"),
        solutionModel: modelValue("solutionModel"),
        debuggingModel: modelValue("debuggingModel"),
        liveUseMic,
        liveAutoAnswer,
        liveProfile: liveProfile.slice(0, 2000),
        liveNativeLanguage: liveExtra.liveNativeLanguage.trim(),
        livePlainEnglish: liveExtra.livePlainEnglish,
        liveScreen: liveExtra.liveScreen,
        historyRetentionDays: liveExtra.historyRetentionDays,
        autoDebrief: liveExtra.autoDebrief,
        liveInterviewLanguage: liveExtra.liveInterviewLanguage,
        liveMicDeviceId: liveExtra.liveMicDeviceId,
      })
      void api.closeSettings()
    } catch {
      setStatus({ kind: "error", text: "Couldn't save. Try again." })
    } finally {
      setSaving(false)
    }
  }

  const logout = async () => {
    await api.logout()
    void api.closeSettings()
  }

  return (
    <div className="flex h-screen flex-col bg-surface text-white" data-testid="settings-window">
      <header className="border-b border-white/10 px-5 pb-0 pt-4">
        <div className="flex items-baseline gap-2">
          <h1 className="text-lg font-semibold">Settings</h1>
          <span className="text-xs text-white/40">
            AI access is included in your Legion membership.
            {version && ` · Version ${version}`}
            {pages.help && (
              <>
                {" · "}
                <button type="button" className="hover:underline" onClick={() => void api.openLink(pages.help!)}>
                  Help
                </button>
              </>
            )}
            {sourceUrl && (
              <>
                {" · "}
                <button type="button" className="hover:underline" onClick={() => void api.openLink(sourceUrl)}>
                  Source code (AGPL-3.0)
                </button>
              </>
            )}
          </span>
        </div>
        <UpdateLine />
        <nav className="mt-3 flex gap-1" role="tablist">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={tab === t.id}
              onClick={() => setTab(t.id)}
              className={`rounded-t px-3 py-1.5 text-xs ${
                tab === t.id ? "border border-b-0 border-white/10 bg-white/[0.06] text-white" : "text-white/55 hover:text-white/85"
              }`}
            >
              {t.label}
            </button>
          ))}
        </nav>
      </header>

      <main className="flex-1 overflow-y-auto px-5 py-4 text-xs">
        {tab === "shortcuts" && (
          <div className={card}>
            <ShortcutSettings />
          </div>
        )}

        {tab === "live" && (
          <div className={`${card} space-y-3`}>
            <label className="flex items-start gap-2">
              <input type="checkbox" className="mt-0.5" checked={liveAutoAnswer} onChange={(e) => setLiveAutoAnswer(e.target.checked)} />
              <span className="text-white/80">Suggest an answer automatically when the interviewer asks a question</span>
            </label>
            <label className="flex items-start gap-2">
              <input type="checkbox" className="mt-0.5" checked={liveUseMic} onChange={(e) => setLiveUseMic(e.target.checked)} />
              <span className="text-white/80">
                Transcribe me too (microphone)
                <span className="block text-white/40">
                  The interviewer is heard through the call audio, you through the microphone, so the transcript and the
                  answers follow the whole conversation. Turn it off to transcribe only the interviewer.
                </span>
              </span>
            </label>
            <div>
              <p className="mb-1 text-white/80">About me (makes answers sound like you)</p>
              <textarea
                value={liveProfile}
                maxLength={2000}
                rows={3}
                onChange={(e) => setLiveProfile(e.target.value)}
                placeholder="e.g. Backend engineer, 5 years of Go and PostgreSQL, led a payments migration at a fintech, applying for senior roles."
                className="w-full resize-none rounded border border-white/10 bg-black/50 p-2 text-xs text-white"
              />
            </div>
            <LiveSettings value={liveExtra} onChange={setLiveExtra} features={account?.features || {}} />
            {account?.live && (
              <p className="text-white/40">
                {account.live.enabled
                  ? `Live sessions started today: ${account.live.sessions_today} / ${account.live.sessions_limit}`
                  : "Live mode is turned off on the server."}
              </p>
            )}
          </div>
        )}

        {tab === "ai" && (
          <div className={`${card} space-y-4`}>
            {providers.length === 0 && <p className="text-white/50">{loading ? "Loading..." : accountError || "No AI providers are available."}</p>}
            {providers.length > 1 && (
              <div>
                <p className="mb-2 text-sm font-medium">AI provider</p>
                <div className="flex gap-2">
                  {providers.map((p) => (
                    <button key={p.id} type="button" className={`flex-1 ${choice(apiProvider === p.id)}`} onClick={() => pickProvider(p.id)}>
                      <span className="text-sm">{p.name}</span>
                      {p.id === "gemini" && <span className="block text-[10px] text-white/45">Fastest: the solution shows while it's written</span>}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {currentProvider &&
              currentProvider.models.length > 1 &&
              MODEL_CATEGORIES.map((c) => (
                <div key={c.key}>
                  <p className="text-sm font-medium">{c.title}</p>
                  <p className="mb-2 text-white/50">{c.description}</p>
                  <div className="space-y-1.5">
                    {currentProvider.models.map((id) => (
                      <button
                        key={id}
                        type="button"
                        className={`block w-full ${choice(modelValue(c.key) === id)}`}
                        onClick={() => setModels((prev) => ({ ...prev, [c.key]: id }))}
                      >
                        {id}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
          </div>
        )}

        {tab === "look" && (
          <div className={card}>
            <AppearanceSettings />
          </div>
        )}

        {tab === "account" && (
          <div className="space-y-3">
          <div className={`${card} flex items-center justify-between gap-3`}>
            <div>
              {account ? (
                <>
                  <p className="text-white/90">
                    {account.email}
                    {account.level && <span className="ml-2 rounded border border-white/15 px-1.5 py-0.5 text-[10px] text-white/70">{account.level.name}</span>}
                  </p>
                  {account.allowance && <Allowance allowance={account.allowance} />}
                  {account.credits && <Credits credits={account.credits} />}
                  <p className="text-white/50">
                    Used today: {account.usage_today} / {account.daily_limit} requests
                  </p>
                </>
              ) : (
                <p className="text-white/60">{accountError || (loading ? "Loading..." : "")}</p>
              )}
            </div>
            <button type="button" onClick={() => void logout()} className="rounded border border-white/15 px-3 py-1.5 text-white hover:bg-white/10">
              Log out
            </button>
          </div>
          {account?.invite && <Invite invite={account.invite} />}
          <div className={`${card} space-y-2`}>
            <p className="text-sm font-medium">Something slow or not working?</p>
            <p className="text-white/50">
              The app keeps a log on this computer: how long each step took (screenshot, upload, AI), which shortcuts were
              pressed, and errors. It has no transcripts, answers or passwords. Copy it and send it to the Legion team.
            </p>
            <div className="flex gap-2">
              <button
                type="button"
                className="rounded border border-white/15 px-3 py-1.5 hover:bg-white/10"
                onClick={async () => {
                  const r = await api.copyLog()
                  setStatus(r.ok ? { kind: "ok", text: `Copied the last ${r.lines} lines of the log.` } : { kind: "error", text: r.error || "Couldn't copy the log." })
                }}
              >
                Copy the log
              </button>
              <button
                type="button"
                className="rounded border border-white/15 px-3 py-1.5 hover:bg-white/10"
                onClick={async () => {
                  const r = await api.openLog()
                  if (!r.ok) setStatus({ kind: "error", text: r.error || "Couldn't open the log." })
                }}
              >
                Open the log file
              </button>
            </div>
          </div>
          {(pages.privacy || pages.terms) && (
            <p className="px-1 text-white/50">
              {pages.privacy && (
                <button type="button" className="hover:underline" onClick={() => void api.openLink(pages.privacy!)}>
                  Privacy policy
                </button>
              )}
              {pages.privacy && pages.terms && " · "}
              {pages.terms && (
                <button type="button" className="hover:underline" onClick={() => void api.openLink(pages.terms!)}>
                  Terms of use
                </button>
              )}
            </p>
          )}
          </div>
        )}
      </main>

      <footer className="flex items-center gap-3 border-t border-white/10 px-5 py-3 text-xs">
        <span className={status?.kind === "error" ? "text-red-300" : status?.kind === "ok" ? "text-green-300" : "text-white/40"}>
          {status?.text || "Shortcut and look changes apply right away. Other settings are saved with Save."}
        </span>
        <button type="button" onClick={() => void api.closeSettings()} className="ml-auto rounded border border-white/15 px-3 py-1.5 hover:bg-white/10">
          Close
        </button>
        <button
          type="button"
          onClick={() => void save()}
          disabled={saving || loading}
          className="rounded bg-white px-4 py-1.5 font-medium text-black hover:bg-white/90 disabled:opacity-40"
        >
          {saving ? "Saving..." : "Save"}
        </button>
      </footer>
    </div>
  )
}

export default SettingsPanel
