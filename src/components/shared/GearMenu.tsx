// The menu under the gear icon. Nothing in it runs an interview action by accident: shortcuts are explained and
// changed in the Settings window; here are only the code language, Settings, Quit and Log out.
import React from "react"
import { LanguageSelector } from "./LanguageSelector"
import { useShortcuts } from "../../lib/useShortcuts"

export function GearMenu({
  currentLanguage,
  setLanguage,
  onClose,
}: {
  currentLanguage: string
  setLanguage: (language: string) => void
  onClose: () => void
}) {
  const api = window.electronAPI
  const keys = useShortcuts()
  const row = "flex w-full items-center justify-between rounded px-2 py-1.5 text-left hover:bg-white/10"
  const hint = (id: string) => keys.label(id) && <span className="text-[10px] text-white/40">{keys.label(id)}</span>

  return (
    <div className="space-y-2 rounded-lg border border-white/10 bg-surface p-3 text-xs text-white/90 shadow-lg" data-testid="gear-menu">
      <button
        type="button"
        className="w-full rounded bg-white px-3 py-2 text-left font-medium text-black hover:bg-white/90"
        onClick={() => {
          onClose()
          void api.openSettings()
        }}
      >
        Settings and shortcuts
        <span className="block text-[10px] font-normal text-black/55">Every shortcut explained, and changeable</span>
      </button>
      <LanguageSelector currentLanguage={currentLanguage} setLanguage={setLanguage} />
      <div className="border-t border-white/10 pt-2">
        <button type="button" className={row} onClick={() => void api.quitApp()}>
          <span>Quit the app</span>
          {hint("quit")}
        </button>
        <button
          type="button"
          className={`${row} text-red-400 hover:text-red-300`}
          onClick={async () => {
            await api.logout()
            window.location.reload()
          }}
        >
          Log out
        </button>
      </div>
    </div>
  )
}

export default GearMenu
