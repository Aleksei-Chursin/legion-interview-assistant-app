// A new version: one line under the Settings title. Windows installs it when the app quits (or now);
// the Mac beta links to the download. Nothing about updates ever covers the overlay.
import React, { useEffect, useState } from "react"
import { statusLine, type UpdateStatus } from "../../../electron/updateStatus"

export function UpdateLine() {
  const api = window.electronAPI
  const [status, setStatus] = useState<UpdateStatus>({ state: "none" })
  useEffect(() => {
    api.getUpdateStatus?.().then((s) => s && setStatus(s)).catch(() => undefined)
    return api.onUpdateStatus?.((s) => setStatus(s))
  }, [api])
  if (status.state === "none") return null
  const tone = status.state === "error" ? "text-amber-200" : "text-sky-300"
  return (
    <p className={`mt-1.5 flex items-center gap-2 text-xs ${tone}`} role="status" data-testid="update-line">
      <span>{statusLine(status)}</span>
      {status.state === "ready" && (
        <button type="button" className="rounded border border-white/15 px-2 py-0.5 text-white hover:bg-white/10" onClick={() => void api.installUpdate()}>
          Restart now
        </button>
      )}
      {status.state === "download" && (
        <button type="button" className="rounded border border-white/15 px-2 py-0.5 text-white hover:bg-white/10" onClick={() => void api.openUpdateDownload()}>
          Download
        </button>
      )}
    </p>
  )
}
