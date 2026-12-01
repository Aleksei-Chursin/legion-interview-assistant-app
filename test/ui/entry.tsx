// Renders one part of the live UI, picked by the URL hash, for the browser tests.
import React from "react"
import { createRoot } from "react-dom/client"
import { LivePanel } from "../../src/components/Live/LivePanel"
import { LiveSettings, liveExtraFrom, type LiveExtra } from "../../src/components/Settings/LiveSettings"
import { installScrollHelper } from "../../src/lib/scroll"
import * as shortcutLogic from "../../electron/shortcutConfig"
import * as shortcutNotes from "../../electron/shortcutNotes"
import { ShortcutSettings } from "../../src/components/Settings/ShortcutSettings"
import { SettingsWindow } from "../../src/_pages/SettingsWindow"
import { GearMenu } from "../../src/components/shared/GearMenu"
import { measureContent } from "../../src/lib/measure"
import { installAppearance } from "../../src/lib/appearance"
import { AppearanceSettings } from "../../src/components/Settings/AppearanceSettings"
import { UpdateRequiredScreen } from "../../src/components/Update/UpdateRequiredScreen"

const view = location.hash.slice(1) || "panel"
installScrollHelper()
installAppearance({ solid: view === "settingswindow" || view === "look" })
;(window as unknown as { __shortcutLogic: typeof shortcutLogic }).__shortcutLogic = shortcutLogic
;(window as unknown as { __shortcutNotes: typeof shortcutNotes }).__shortcutNotes = shortcutNotes
;(window as unknown as { __measure: typeof measureContent }).__measure = measureContent

function TallPage() {
  return (
    <div style={{ height: 3000, background: "linear-gradient(#222, #555)" }} data-testid="tall">
      A long solution
    </div>
  )
}

// A page that can't scroll, with one long code box inside it.
function BoxPage() {
  return (
    <div style={{ height: 400, overflow: "hidden" }}>
      <pre data-testid="box" style={{ height: 300, overflowY: "auto", margin: 0 }}>
        {Array.from({ length: 200 }, (_, i) => `line ${i}`).join("\n")}
      </pre>
    </div>
  )
}

function ShortcutsHarness() {
  return (
    <div className="w-[450px] bg-black p-4 text-white">
      <ShortcutSettings />
    </div>
  )
}

function SettingsHarness() {
  const [value, setValue] = React.useState<LiveExtra>(liveExtraFrom({ liveNativeLanguage: "Russian", historyRetentionDays: 90 }))
  return (
    <div className="w-[450px] bg-black p-4 text-white">
      <LiveSettings value={value} onChange={setValue} features={{ screen: true, debrief: true }} />
      <pre data-testid="value">{JSON.stringify(value)}</pre>
    </div>
  )
}

createRoot(document.getElementById("root")!).render(
  view === "settings" ? (
    <SettingsHarness />
  ) : view === "shortcuts" ? (
    <ShortcutsHarness />
  ) : view === "settingswindow" ? (
    <SettingsWindow />
  ) : view === "look" ? (
    <div className="w-[600px] bg-surface p-4 text-xs text-white">
      <AppearanceSettings />
    </div>
  ) : view === "update-required" ? (
    <UpdateRequiredScreen info={{ minVersion: "1.8.0", message: "This version of the app (1.7.0) is no longer supported. Please update to version 1.8.0 or newer to keep using it." }} />
  ) : view === "measure" ? (
    // A bar with a menu popping out below it, like the gear menu.
    <div id="measured" style={{ position: "relative", width: 300 }}>
      <div style={{ height: 40 }}>bar</div>
      <div data-popup style={{ position: "absolute", top: 44, left: 100, width: 320, height: 300, background: "#111" }} />
    </div>
  ) : view === "gear" ? (
    <div className="w-80 bg-black p-4">
      <GearMenu currentLanguage="python" setLanguage={() => {}} onClose={() => {}} />
    </div>
  ) : view === "scroll" ? (
    <TallPage />
  ) : view === "scrollbox" ? (
    <BoxPage />
  ) : (
    <LivePanel />
  )
)
