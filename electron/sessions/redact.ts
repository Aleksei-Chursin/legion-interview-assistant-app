// Anonymising a debrief before a member shares it with the Legion.

const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g
const URL_RE = /\bhttps?:\/\/[^\s)]+|\bwww\.[^\s)]+/gi
// A leading + with 8+ digits, or 10+ digits in a row (dates like 2026-11-06 stay).
const PHONE = /\+\d[\d\s().-]{7,}\d|(?:\d[\s().-]?){10,}/g
const MONEY = [
  /(?:[$€£₽¥]|USD|EUR|GBP|RUB|CHF|PLN|CZK)\s?\d[\d\s.,]*(?:\s?[kKmM](?![a-z]))?/g,
  /\b\d[\d\s.,]*\s?(?:[kKmM]\b\s*)?(?:[$€£₽]|usd|eur|gbp|rub|руб(?:лей|\.)?|тыс(?:яч|\.)?|k\b|dollars|euros|pounds)/gi
]
// "I'm Anna Petrova", "My name is ...", "Меня зовут ...": the lead-in is any case, the name is capitalised.
const SELF_NAME = /(?<![\p{L}])((?:[Mm]y name is|I['’]?m|I am|[Мм]еня зовут)\s+)([A-ZА-ЯЁ][a-zа-яё]+(?: [A-ZА-ЯЁ][a-zа-яё]+)?)/gu

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")

export interface RedactOptions {
  /** Company and product names (e.g. from the prep pack's job description). */
  companies?: string[]
  /** People's names known for this interview. */
  names?: string[]
}

export function redactText(text: string, opts: RedactOptions = {}): string {
  let out = text.replace(EMAIL, "[email]").replace(URL_RE, "[link]").replace(PHONE, "[phone]")
  for (const re of MONEY) out = out.replace(re, "[amount] ")
  out = out.replace(SELF_NAME, (_m, lead: string) => `${lead}[name]`)
  const words = (list: string[] = []) => list.map((w) => w.trim()).filter((w) => w.length >= 2).sort((a, b) => b.length - a.length)
  for (const c of words(opts.companies)) out = out.replace(new RegExp(`(?<![\\p{L}\\p{N}])${escape(c)}(?![\\p{L}\\p{N}])`, "giu"), "[company]")
  for (const n of words(opts.names)) out = out.replace(new RegExp(`(?<![\\p{L}\\p{N}])${escape(n)}(?![\\p{L}\\p{N}])`, "giu"), "[name]")
  return out.replace(/ {2,}/g, " ").replace(/ +([.,;:!?])/g, "$1").trim()
}

/** Redacts every string inside a JSON-like value. */
export function redactDeep<T>(value: T, opts: RedactOptions = {}): T {
  if (typeof value === "string") return redactText(value, opts) as unknown as T
  if (Array.isArray(value)) return value.map((v) => redactDeep(v, opts)) as unknown as T
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) out[k] = redactDeep(v, opts)
    return out as T
  }
  return value
}

/** Likely company names in a job description: "at Acme", "Acme is hiring", "About Acme". */
export function companiesFromJob(job: string): string[] {
  const found = new Set<string>()
  const patterns = [
    /\b(?:[Aa]t|[Jj]oin|[Jj]oining|[Aa]bout)[ \t]+([A-Z][\w&.-]*(?:[ \t][A-Z][\w&.-]*){0,2})/g,
    /\b([A-Z][\w&.-]*(?:[ \t][A-Z][\w&.-]*){0,2})[ \t]+(?:is hiring|is looking|is a|are hiring)/g
  ]
  const skip = new Set(["We", "Our", "The", "You", "Us", "This", "Senior", "Junior", "Lead", "Remote", "Hybrid"])
  for (const re of patterns) {
    for (const m of job.matchAll(re)) {
      const name = m[1].trim()
      if (!skip.has(name.split(" ")[0]) && name.length > 1) found.add(name)
    }
  }
  return [...found]
}
