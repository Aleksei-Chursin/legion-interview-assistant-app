// Splitting prep material into chunks and finding the relevant ones (BM25 keyword search).

/** Splits text into chunks of at most `max` characters along blank lines, headings and sentences. */
export function chunkText(text: string, max = 600): string[] {
  const blocks = text
    .replace(/\r\n/g, "\n")
    .split(/\n\s*\n|\n(?=#{1,6} |[A-ZА-ЯЁ][A-ZА-ЯЁ &/-]{3,}\n)/)
    .map((b) => b.trim())
    .filter(Boolean)
  const chunks: string[] = []
  let current = ""
  const push = () => {
    if (current.trim()) chunks.push(current.trim())
    current = ""
  }
  for (const block of blocks) {
    if (block.length > max) {
      push()
      const sentences = block.match(/[^.!?\n]+[.!?]*\s*|\n/g) || [block]
      for (const s of sentences) {
        if ((current + s).length > max) push()
        if (s.length > max) {
          for (let i = 0; i < s.length; i += max) chunks.push(s.slice(i, i + max).trim())
          continue
        }
        current += s
      }
      push()
      continue
    }
    if ((current ? current.length + 2 : 0) + block.length > max) push()
    current = current ? `${current}\n\n${block}` : block
  }
  push()
  return chunks.filter(Boolean)
}

const STOP = new Set(
  (
    "a an and are as at be but by for from has have i in is it its me my of on or our so that the their them they this to was we were what when where which who will with you your " +
    "и в во не что он на я с со как а то все она так его но да ты к у же вы за бы по только ее мне было вот от меня еще нет о из ему теперь когда даже ну вдруг ли если уже или ни быть был него до вас нибудь опять уж вам ведь там потом себя ничего ей может они тут где есть надо ней для мы тебя их чем была сам чтоб без будто чего раз тоже себе под будет ж тогда кто этот того потому этого какой совсем ним здесь этом один почти мой тем чтобы нее сейчас были куда зачем всех никогда можно при наконец два об другой хоть после над больше тот через эти нас про всего них какая много разве три эту моя впрочем хорошо свою этой перед иногда лучше чуть том нельзя такой им более всегда конечно всю между"
  ).split(/\s+/)
)

export function tokenize(text: string): string[] {
  return (text.toLowerCase().match(/[\p{L}\p{N}][\p{L}\p{N}+#.-]*/gu) || [])
    .map((t) => t.replace(/[.-]+$/, ""))
    .filter((t) => t.length > 1 && !STOP.has(t))
}

export class Bm25 {
  private docs: string[][]
  private df = new Map<string, number>()
  private avgLen: number

  constructor(readonly chunks: string[], private readonly k1 = 1.2, private readonly b = 0.75) {
    this.docs = chunks.map(tokenize)
    for (const d of this.docs) for (const t of new Set(d)) this.df.set(t, (this.df.get(t) || 0) + 1)
    this.avgLen = this.docs.reduce((n, d) => n + d.length, 0) / Math.max(1, this.docs.length)
  }

  private idf(t: string): number {
    const n = this.df.get(t) || 0
    return Math.log(1 + (this.docs.length - n + 0.5) / (n + 0.5))
  }

  /** Top `k` chunks for the query, best first; only chunks sharing a word with the query. */
  search(query: string, k = 3): { chunk: string; score: number; index: number }[] {
    const terms = [...new Set(tokenize(query))]
    if (!terms.length) return []
    const scored = this.docs.map((doc, index) => {
      const tf = new Map<string, number>()
      for (const t of doc) tf.set(t, (tf.get(t) || 0) + 1)
      let score = 0
      for (const t of terms) {
        const f = tf.get(t) || 0
        if (!f) continue
        score += this.idf(t) * ((f * (this.k1 + 1)) / (f + this.k1 * (1 - this.b + (this.b * doc.length) / (this.avgLen || 1))))
      }
      return { chunk: this.chunks[index], score, index }
    })
    return scored.filter((s) => s.score > 0).sort((a, b) => b.score - a.score).slice(0, k)
  }
}

/** Joins the best chunks into an excerpt that fits in `maxChars`. */
export function excerpt(index: Bm25, query: string, k = 3, maxChars = 4000): string {
  const out: string[] = []
  let used = 0
  for (const hit of index.search(query, k)) {
    if (used + hit.chunk.length + 5 > maxChars) break
    out.push(hit.chunk)
    used += hit.chunk.length + 5
  }
  return out.join("\n---\n")
}
