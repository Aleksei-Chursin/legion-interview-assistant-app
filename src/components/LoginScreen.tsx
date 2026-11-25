import React, { useEffect, useState } from "react"
import { Button } from "./ui/button"
import { Input } from "./ui/input"

interface LoginScreenProps {
  onLoggedIn: (email: string) => void
  /** Shown above the form, e.g. "Your subscription isn't active anymore". */
  notice?: string | null
}

export const LoginScreen: React.FC<LoginScreenProps> = ({ onLoggedIn, notice }) => {
  const [step, setStep] = useState<"email" | "code">("email")
  const [email, setEmail] = useState("")
  const [code, setCode] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [info, setInfo] = useState<string | null>(notice ?? null)
  const [joinUrl, setJoinUrl] = useState("https://legionaries.circle.so")
  const [sourceUrl, setSourceUrl] = useState<string | null>(null)
  const [version, setVersion] = useState<string | null>(null)

  useEffect(() => setInfo(notice ?? null), [notice])

  useEffect(() => {
    window.electronAPI
      .getLegionLinks()
      .then((links: { joinUrl: string; sourceUrl: string; version?: string }) => {
        setJoinUrl(links.joinUrl)
        setSourceUrl(links.sourceUrl)
        setVersion(links.version || null)
      })
      .catch(() => undefined)
  }, [])

  const sendCode = async (e?: React.FormEvent) => {
    e?.preventDefault()
    if (!email.trim() || busy) return
    setBusy(true)
    setError(null)
    const result = await window.electronAPI.requestLoginCode(email.trim())
    setBusy(false)
    if (!result.ok) {
      setError(result.error || "Couldn't send the code. Try again.")
      return
    }
    setInfo(result.message || "Check your inbox for a 6-digit code.")
    setCode("")
    setStep("code")
  }

  const verify = async (e?: React.FormEvent) => {
    e?.preventDefault()
    if (code.replace(/\D/g, "").length !== 6 || busy) return
    setBusy(true)
    setError(null)
    const result = await window.electronAPI.verifyLoginCode(email.trim(), code)
    setBusy(false)
    if (!result.ok) {
      setError(result.error || "That code didn't work.")
      return
    }
    onLoggedIn(result.email || email.trim())
  }

  return (
    <div className="drag-region bg-black min-h-screen flex flex-col items-center justify-center p-6">
      <div className="max-w-md w-full bg-black border border-white/10 rounded-xl p-6 shadow-lg">
        <h1 className="text-2xl font-bold text-white mb-2 flex items-center gap-2">
          <span>Legion Interview Assistant</span>
          <button
            type="button"
            onClick={() => void window.electronAPI.minimizeWindow()}
            title="Minimize (to read the code in your email, for example)"
            aria-label="Minimize"
            className="ml-auto rounded px-2 text-base font-normal text-white/40 hover:bg-white/10 hover:text-white/80"
          >
            –
          </button>
          <button
            type="button"
            onClick={() => void window.electronAPI.quitApp()}
            title="Quit"
            aria-label="Quit"
            className="rounded px-2 text-base font-normal text-white/40 hover:bg-white/10 hover:text-white/80"
          >
            ✕
          </button>
        </h1>
        <p className="text-white/60 text-sm mb-6">
          Free for members of the Legion. Log in with the email you use for your Legion subscription.
        </p>

        {info && (
          <div className="mb-4 rounded-lg border border-white/10 bg-white/5 p-3 text-sm text-white/80">
            {info}
          </div>
        )}
        {error && (
          <div className="mb-4 rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-300">
            {error}
          </div>
        )}

        {step === "email" ? (
          <form onSubmit={sendCode} className="space-y-3">
            <label className="text-sm font-medium text-white" htmlFor="legion-email">
              Email
            </label>
            <Input
              id="legion-email"
              type="email"
              autoFocus
              value={email}
              onChange={(e: React.ChangeEvent<HTMLInputElement>) => setEmail(e.target.value)}
              placeholder="you@example.com"
              className="bg-black/50 border-white/10 text-white"
            />
            <Button
              type="submit"
              disabled={busy || !email.trim()}
              className="w-full px-4 py-3 bg-white text-black rounded-xl font-medium hover:bg-white/90 transition-colors"
            >
              {busy ? "Sending..." : "Send login code"}
            </Button>
          </form>
        ) : (
          <form onSubmit={verify} className="space-y-3">
            <label className="text-sm font-medium text-white" htmlFor="legion-code">
              6-digit code sent to {email.trim()}
            </label>
            <Input
              id="legion-code"
              inputMode="numeric"
              autoFocus
              maxLength={7}
              value={code}
              onChange={(e: React.ChangeEvent<HTMLInputElement>) => setCode(e.target.value.replace(/[^\d ]/g, ""))}
              placeholder="123456"
              className="bg-black/50 border-white/10 text-white tracking-[0.4em] text-center text-lg"
            />
            <Button
              type="submit"
              disabled={busy || code.replace(/\D/g, "").length !== 6}
              className="w-full px-4 py-3 bg-white text-black rounded-xl font-medium hover:bg-white/90 transition-colors"
            >
              {busy ? "Checking..." : "Log in"}
            </Button>
            <div className="flex justify-between text-xs text-white/50">
              <button type="button" className="hover:text-white/80" onClick={() => { setStep("email"); setError(null) }}>
                Use another email
              </button>
              <button type="button" className="hover:text-white/80" onClick={() => sendCode()} disabled={busy}>
                Resend code
              </button>
            </div>
          </form>
        )}

        <div className="mt-6 text-white/40 text-xs text-center">
          Not a member yet?{" "}
          <button type="button" className="text-blue-400 hover:underline" onClick={() => window.electronAPI.openLink(joinUrl)}>
            Join the Legion
          </button>
          {sourceUrl && (
            <>
              {" · "}
              <button type="button" className="hover:underline" onClick={() => window.electronAPI.openLink(sourceUrl)}>
                Source code (AGPL-3.0)
              </button>
            </>
          )}
          {version && <span> · v{version}</span>}
        </div>
      </div>
    </div>
  )
}
