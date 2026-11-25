// What the Settings window shows (index.html#settings).
import React from "react"
import { ToastContext } from "../contexts/toast"
import { SettingsPanel } from "../components/Settings/SettingsPanel"

// Parts of Settings that report problems use the app's toast; here a console line is enough.
const toast = { showToast: (title: string, description: string) => console.log(`${title}: ${description}`) }

export function SettingsWindow() {
  return (
    <ToastContext.Provider value={toast}>
      <SettingsPanel />
    </ToastContext.Provider>
  )
}

export default SettingsWindow
