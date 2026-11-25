// Settings → Look: colour scheme and panel transparency. Changes apply to every window right away.
import React from "react"
import {
  MAX_TRANSPARENCY,
  THEME_CHOICES,
  TRANSPARENCY_STEP,
  hintsReadable,
  type Theme,
  type ThemeChoice,
} from "../../../electron/appearance"
import { applyAppearance, useAppearance } from "../../lib/appearance"
import { useShortcuts } from "../../lib/useShortcuts"

const pct = (n: number) => Math.round(n * 100)

/** A small "Aa" tile in a scheme's colours ("system" shows dark and light side by side). */
function Swatch({ id }: { id: ThemeChoice }) {
  const tile = (theme: Theme, half?: "left" | "right") => (
    <span
      data-theme={theme}
      className={`flex h-full flex-1 items-center justify-center bg-surface text-[11px] font-semibold text-white ${half === "left" ? "rounded-l" : half === "right" ? "rounded-r" : "rounded"}`}
      style={{ ["--panel-alpha" as string]: 1 }}
    >
      Aa
    </span>
  )
  return (
    <span className="flex h-8 w-12 shrink-0 overflow-hidden rounded border border-white/15" aria-hidden>
      {id === "system" ? (
        <>
          {tile("dark", "left")}
          {tile("light", "right")}
        </>
      ) : (
        tile(id)
      )}
    </span>
  )
}

/** The overlay in the chosen look, over a bright page and a dark editor, to judge readability. */
function Preview({ theme, transparency }: { theme: Theme; transparency: number }) {
  return (
    <div className="relative overflow-hidden rounded-lg border border-white/10" data-testid="look-preview">
      <div className="flex h-[132px]" aria-hidden>
        <div className="flex-1 space-y-2 p-3" style={{ background: "#ffffff" }}>
          {[90, 70, 85, 60, 75].map((w, i) => (
            <div key={i} className="h-2 rounded" style={{ width: `${w}%`, background: i === 0 ? "#1f2937" : "#9ca3af" }} />
          ))}
        </div>
        <div className="flex-1 space-y-2 p-3" style={{ background: "#0d1117" }}>
          {[60, 80, 45, 70, 55].map((w, i) => (
            <div key={i} className="h-2 rounded" style={{ width: `${w}%`, background: ["#ff7b72", "#79c0ff", "#d2a8ff", "#7ee787", "#c9d1d9"][i] }} />
          ))}
        </div>
      </div>
      <div
        data-theme={theme}
        className="absolute inset-x-6 top-4 rounded-lg border border-white/10 bg-surface p-2.5 text-[11px] text-white shadow-lg"
        style={{ ["--panel-alpha" as string]: Math.round((1 - transparency) * 100) / 100 }}
        data-testid="look-preview-panel"
      >
        <p className="font-medium text-white/90">Use a hash map: one pass, O(n) time.</p>
        <p className="mt-0.5 text-white/50">Hint text looks like this.</p>
        <p className="mt-0.5 text-sky-300">Follow-up: what if the input doesn't fit in memory?</p>
      </div>
    </div>
  )
}

export function AppearanceSettings() {
  const api = window.electronAPI
  const look = useAppearance()
  const keys = useShortcuts()
  const set = (patch: { theme?: ThemeChoice; transparency?: number }) => {
    void api.setAppearance(patch).then(applyAppearance)
  }
  const readable = hintsReadable(look.resolved, look.transparency)
  const more = keys.label("opacityDown")
  const less = keys.label("opacityUp")

  return (
    <div className="space-y-4" data-testid="look-settings">
      <section>
        <p className="mb-2 text-sm font-medium">Colour scheme</p>
        <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Colour scheme">
          {THEME_CHOICES.map((c) => {
            const on = look.theme === c.id
            return (
              <button
                key={c.id}
                type="button"
                role="radio"
                aria-checked={on}
                onClick={() => set({ theme: c.id })}
                className={`flex items-start gap-2.5 rounded-lg border p-2 text-left ${on ? "border-white/40 bg-white/10" : "border-white/10 hover:bg-white/5"}`}
              >
                <Swatch id={c.id} />
                <span>
                  <span className="block text-white/90">{c.label}</span>
                  <span className="block text-[11px] leading-snug text-white/50">{c.description}</span>
                </span>
              </button>
            )
          })}
        </div>
      </section>

      <section>
        <div className="mb-1 flex items-baseline justify-between">
          <label htmlFor="look-transparency" className="text-sm font-medium">
            Transparency
          </label>
          <span className="text-white/70" data-testid="transparency-value">
            {pct(look.transparency) === 0 ? "Solid" : `${pct(look.transparency)}%`}
          </span>
        </div>
        <input
          id="look-transparency"
          type="range"
          min={0}
          max={pct(MAX_TRANSPARENCY)}
          step={pct(TRANSPARENCY_STEP)}
          value={pct(look.transparency)}
          onChange={(e) => set({ transparency: Number(e.target.value) / 100 })}
          className="w-full accent-sky-500"
        />
        <div className="flex justify-between text-[11px] text-white/50">
          <span>Solid</span>
          <span>See-through ({pct(MAX_TRANSPARENCY)}% max)</span>
        </div>
        <p className="mt-2 text-white/50">
          Only the panel backgrounds let the screen behind show through. Text is never faded.
          {more && less && ` Shortcuts: ${more} for more see-through, ${less} for more solid.`}
        </p>
        <p className={`mt-1 ${readable ? "text-green-300" : "text-amber-200"}`} role="status" data-testid="look-readability">
          {readable
            ? "All text stays readable over any window behind the overlay."
            : "Grey hint text gets hard to read over very bright or very dark windows at this level. Main text stays readable."}
        </p>
      </section>

      <section>
        <p className="mb-2 text-sm font-medium">Preview</p>
        <Preview theme={look.resolved} transparency={look.transparency} />
      </section>
    </div>
  )
}

export default AppearanceSettings
