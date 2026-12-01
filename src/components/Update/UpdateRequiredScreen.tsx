// Shown instead of everything else when the Legion server no longer supports this app version.
// Windows downloads the update by itself and offers "Restart and update"; the Mac beta links to the download.
import React, { useEffect, useRef, useState } from "react"
import { statusLine, type UpdateStatus } from "../../../electron/updateStatus"
import type { UpdateRequired } from "../../../electron/appVersion"

export function UpdateRequiredScreen({ info }: { info: UpdateRequired }) {
  const api = window.electronAPI
  const box = useRef<HTMLDivElement>(null)
  const [status, setStatus] = useState<UpdateStatus>({ state: "none" })

  useEffect(() => {
    api.getUpdateStatus?.().then((s: UpdateStatus) => s && setStatus(s)).catch(() => undefined)
    return api.onUpdateStatus?.((s: UpdateStatus) => setStatus(s))
  }, [api])

  // The overlay may be sized to a small answer card: make room for this screen.
  useEffect(() => {
    const el = box.current
    if (el) void api.updateContentDimensions({ width: el.offsetWidth, height: el.offsetHeight })
  }, [api, status.state])

  const line = statusLine(status)
  return (
    <div className="drag-region min-h-screen flex items-start justify-start p-4">
      <div ref={box} className="w-[420px] rounded-xl border border-white/10 bg-black p-6 shadow-lg" role="alertdialog" aria-labelledby="update-required-title" data-testid="update-required">
        <h1 id="update-required-title" className="mb-2 flex items-center gap-2 text-lg font-semibold text-white">
          <span>Please update the app</span>
          <button
            type="button"
            onClick={() => void api.quitApp()}
            title="Quit"
            aria-label="Quit"
            className="ml-auto rounded px-2 text-base font-normal text-white/40 hover:bg-white/10 hover:text-white/80"
          >
            ✕
          </button>
        </h1>
        <p className="text-sm text-white/70">{info.message}</p>
        {line && <p className="mt-3 text-xs text-sky-300" role="status">{line}</p>}
        <div className="mt-5 flex gap-2">
          {status.state === "ready" ? (
            <button type="button" className="rounded-lg bg-white px-4 py-2 text-sm font-medium text-black hover:bg-white/90" onClick={() => void api.installUpdate()}>
              Restart and update
            </button>
          ) : status.state === "downloading" ? null : (
            <button type="button" className="rounded-lg bg-white px-4 py-2 text-sm font-medium text-black hover:bg-white/90" onClick={() => void api.openUpdateDownload()}>
              Download the new version
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
