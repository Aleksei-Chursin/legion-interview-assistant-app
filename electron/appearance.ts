// How the overlay looks: the colour scheme and how much of the screen behind it shows through.
// Plain data and maths, shared by the main process, the pages and the tests.
//
// Design rules this follows (WCAG 2.2 and Material's dark-theme guidance):
// - Text needs 4.5:1 contrast with what is directly behind it (3:1 for big text and controls).
// - Transparency only applies to the panel background. Text is never faded, and the panel keeps
//   enough of its own colour that text stays readable over a white page or a black terminal.
// - Dark surfaces are dark grey, not black, and text is off-white, not pure white (less glare).
// - Light pastel accents (red-300, sky-300...) are made for dark backgrounds. In the light scheme each
//   shade is swapped for its darker mirror (300 -> 800, 400 -> 700), so accents keep 4.5:1 on white.

export type ThemeChoice = "system" | "dark" | "light" | "contrast"
export type Theme = "dark" | "light" | "contrast"

export interface Appearance {
  /** What the member picked. */
  theme: ThemeChoice
  /** The scheme in use now ("system" turned into dark or light). */
  resolved: Theme
  /** 0 = solid panel; MAX_TRANSPARENCY = the most see-through allowed. Text is never faded. */
  transparency: number
}

export const THEME_CHOICES: { id: ThemeChoice; label: string; description: string }[] = [
  { id: "system", label: "Match my computer", description: "Dark or light, the same as your Windows or macOS setting." },
  { id: "dark", label: "Dark", description: "Light text on dark grey. Less glare in a dim room." },
  { id: "light", label: "Light", description: "Dark text on white. Easier to read in a bright room." },
  { id: "contrast", label: "High contrast", description: "White on black with the brightest text and borders. Easiest to read." },
]

/** Almost solid by default: the panel hides what's behind it, so answers are readable on any screen. */
export const DEFAULT_TRANSPARENCY = 0.05
/** Past this, even the main text of the dark scheme over a white page drops below 4.5:1. */
export const MAX_TRANSPARENCY = 0.35
export const TRANSPARENCY_STEP = 0.05

export const DEFAULT_APPEARANCE: Appearance = { theme: "system", resolved: "dark", transparency: DEFAULT_TRANSPARENCY }

export function cleanThemeChoice(value: unknown): ThemeChoice | null {
  return value === "system" || value === "dark" || value === "light" || value === "contrast" ? value : null
}

/** A transparency the overlay allows: 0..MAX_TRANSPARENCY, on 5% steps. null for anything that isn't a number. */
export function cleanTransparency(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null
  const stepped = Math.round(value / TRANSPARENCY_STEP) * TRANSPARENCY_STEP
  return Math.round(Math.min(MAX_TRANSPARENCY, Math.max(0, stepped)) * 100) / 100
}

/** "system" follows the computer: its high-contrast mode first, then dark or light. */
export function resolveTheme(choice: ThemeChoice, os: { dark: boolean; highContrast?: boolean }): Theme {
  if (choice !== "system") return choice
  if (os.highContrast) return "contrast"
  return os.dark ? "dark" : "light"
}

// ---------- colours ----------

type RGB = [number, number, number]

/** Colour families the pages use. Their shades follow the scheme (see the note at the top). */
export const FAMILIES = ["red", "amber", "yellow", "green", "emerald", "sky", "blue", "gray", "zinc"] as const
export const SHADES = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950] as const
type Family = (typeof FAMILIES)[number]

// Tailwind's default palette (v3), in SHADES order.
const PALETTE: Record<Family, string[]> = {
  red: ["#fef2f2", "#fee2e2", "#fecaca", "#fca5a5", "#f87171", "#ef4444", "#dc2626", "#b91c1c", "#991b1b", "#7f1d1d", "#450a0a"],
  amber: ["#fffbeb", "#fef3c7", "#fde68a", "#fcd34d", "#fbbf24", "#f59e0b", "#d97706", "#b45309", "#92400e", "#78350f", "#451a03"],
  yellow: ["#fefce8", "#fef9c3", "#fef08a", "#fde047", "#facc15", "#eab308", "#ca8a04", "#a16207", "#854d0e", "#713f12", "#422006"],
  green: ["#f0fdf4", "#dcfce7", "#bbf7d0", "#86efac", "#4ade80", "#22c55e", "#16a34a", "#15803d", "#166534", "#14532d", "#052e16"],
  emerald: ["#ecfdf5", "#d1fae5", "#a7f3d0", "#6ee7b7", "#34d399", "#10b981", "#059669", "#047857", "#065f46", "#064e3b", "#022c22"],
  sky: ["#f0f9ff", "#e0f2fe", "#bae6fd", "#7dd3fc", "#38bdf8", "#0ea5e9", "#0284c7", "#0369a1", "#075985", "#0c4a6e", "#082f49"],
  blue: ["#eff6ff", "#dbeafe", "#bfdbfe", "#93c5fd", "#60a5fa", "#3b82f6", "#2563eb", "#1d4ed8", "#1e40af", "#1e3a8a", "#172554"],
  gray: ["#f9fafb", "#f3f4f6", "#e5e7eb", "#d1d5db", "#9ca3af", "#6b7280", "#4b5563", "#374151", "#1f2937", "#111827", "#030712"],
  zinc: ["#fafafa", "#f4f4f5", "#e4e4e7", "#d4d4d8", "#a1a1aa", "#71717a", "#52525b", "#3f3f46", "#27272a", "#18181b", "#09090b"],
}

interface ThemeTokens {
  scheme: "dark" | "light"
  /** Text and icons ("white" in the class names). */
  fg: RGB
  /** Page background, fields and menus ("black" in the class names). */
  bg: RGB
  /** Panels: answers, the live bar, command bars. */
  surface: RGB
  /** Raised parts on a panel. */
  raised: RGB
  /** Behind code. */
  code: RGB
  /** Which palette shade (by index in SHADES) stands in for shade i. */
  shade: (i: number) => number
  /** Faint text (text-white/40 and such) is raised to this, so hints stay readable. */
  textFloor: number
  /** Faint borders are raised to this (only where borders must stand out). */
  borderFloor?: number
}

export const THEMES: Record<Theme, ThemeTokens> = {
  dark: { scheme: "dark", fg: [245, 245, 247], bg: [10, 10, 11], surface: [18, 18, 20], raised: [30, 30, 33], code: [22, 27, 34], shade: (i) => i, textFloor: 0.55 },
  light: { scheme: "light", fg: [17, 17, 20], bg: [255, 255, 255], surface: [250, 250, 250], raised: [238, 238, 241], code: [236, 238, 242], shade: (i) => Math.min(SHADES.length - 1, SHADES.length - i), textFloor: 0.62 },
  contrast: { scheme: "dark", fg: [255, 255, 255], bg: [0, 0, 0], surface: [0, 0, 0], raised: [20, 20, 20], code: [12, 12, 12], shade: (i) => Math.max(0, i - 1), textFloor: 0.85, borderFloor: 0.5 },
}

function hexRgb(hex: string): RGB {
  const n = parseInt(hex.slice(1), 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}
const triplet = (c: RGB) => c.join(" ")

/** The colour a palette class (say "sky-300") has in a scheme. */
export function shadeColor(theme: Theme, family: Family, shade: (typeof SHADES)[number]): RGB {
  const i = SHADES.indexOf(shade)
  return hexRgb(PALETTE[family][THEMES[theme].shade(i)])
}

/** CSS variables for one scheme. */
export function themeVariables(theme: Theme): Record<string, string> {
  const t = THEMES[theme]
  const vars: Record<string, string> = {
    "--fg": triplet(t.fg),
    "--bg": triplet(t.bg),
    "--surface": triplet(t.surface),
    "--raised": triplet(t.raised),
    "--code": triplet(t.code),
  }
  for (const family of FAMILIES) for (const shade of SHADES) vars[`--c-${family}-${shade}`] = triplet(shadeColor(theme, family, shade))
  return vars
}

const FADED = [20, 25, 30, 35, 40, 45, 50, 55, 60, 65, 70, 75, 80, 85]
const THIN_BORDERS = [5, 10, 15, 20, 25, 30, 40]

/** The style sheet the pages add once: every scheme's variables, plus the readability floors. */
export function appearanceCss(): string {
  const block = (selector: string, theme: Theme) => {
    const vars = Object.entries(themeVariables(theme)).map(([k, v]) => `${k}:${v};`).join("")
    return `${selector}{color-scheme:${THEMES[theme].scheme};${vars}}`
  }
  const out = [
    block(':root,[data-theme="dark"]', "dark"),
    block('[data-theme="light"]', "light"),
    block('[data-theme="contrast"]', "contrast"),
    ":root{--panel-alpha:0.95}",
  ]
  // [class~=...] matches the exact class only, so hover:/focus: versions keep working; :where() keeps it weak.
  for (const theme of Object.keys(THEMES) as Theme[]) {
    const t = THEMES[theme]
    const scope = theme === "dark" ? ':where(:root:not([data-theme]),[data-theme="dark"])' : `:where([data-theme="${theme}"])`
    for (const a of FADED) {
      if (a / 100 < t.textFloor) out.push(`${scope} [class~="text-white/${a}"]{color:rgb(var(--fg) / ${t.textFloor})}`)
    }
    if (t.borderFloor) {
      for (const a of THIN_BORDERS) {
        if (a / 100 < t.borderFloor) out.push(`${scope} [class~="border-white/${a}"]{border-color:rgb(var(--fg) / ${t.borderFloor})}`)
      }
    }
  }
  return out.join("\n")
}

/** Background for a window before its page paints (hex), so a light scheme doesn't flash dark. */
export function windowBackground(theme: Theme): string {
  return "#" + THEMES[theme].surface.map((c) => c.toString(16).padStart(2, "0")).join("")
}

// ---------- contrast maths (WCAG 2.2) ----------

function channel(c: number): number {
  const s = c / 255
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
}
export function luminance([r, g, b]: RGB): number {
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b)
}
export function contrastRatio(a: RGB, b: RGB): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}
/** `top` drawn at `alpha` over `under` (browsers blend in sRGB). */
export function blend(top: RGB, alpha: number, under: RGB): RGB {
  return top.map((c, i) => c * alpha + under[i] * (1 - alpha)) as RGB
}

const BLACK: RGB = [0, 0, 0]
const WHITE: RGB = [255, 255, 255]

/**
 * Lowest contrast of a colour on the panel, whatever is behind the overlay (the worst cases are a
 * pure white or a pure black screen). `alpha` is the text's own alpha (text-white/60 = 0.6).
 */
export function worstContrast(theme: Theme, transparency: number, color: RGB = THEMES[theme].fg, alpha = 1): number {
  let worst = Infinity
  for (const behind of [BLACK, WHITE]) {
    const panel = blend(THEMES[theme].surface, 1 - transparency, behind)
    worst = Math.min(worst, contrastRatio(blend(color, alpha, panel), panel))
  }
  return worst
}

/** True when even faint text (hints, labels) stays at 4.5:1 or better over any screen. */
export function hintsReadable(theme: Theme, transparency: number): boolean {
  return worstContrast(theme, transparency, THEMES[theme].fg, THEMES[theme].textFloor) >= 4.5
}
