import React from "react"
import ReactDOM from "react-dom/client"
import App from "./App"
import { SettingsWindow } from "./_pages/SettingsWindow"
import "./index.css"
import { installScrollHelper } from "./lib/scroll"
import { installAppearance } from "./lib/appearance"

installScrollHelper()
installAppearance({ solid: window.location.hash === "#settings" })

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    {window.location.hash === "#settings" ? <SettingsWindow /> : <App />}
  </React.StrictMode>
)
