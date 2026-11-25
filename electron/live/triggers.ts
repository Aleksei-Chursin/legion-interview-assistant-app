// Spoken cues that make the live panel act on its own.

const norm = (t: string) => t.toLowerCase().replace(/[’`]/g, "'").replace(/\s+/g, " ").trim()

/** "Do you have any questions for us?" and its variants (English, Russian, German, Spanish). */
const QUESTIONS_FOR_US = [
  /\b(any|have (any|some)|got any) (more |other |final |last )?questions\b.*\b(for|to) (us|me|the team)\b/,
  /\bdo you have any (more |other |final |last )?questions\b/,
  /\b(is there )?anything (else )?(you'?d|you would|you want to|you wanted to) (like to )?(ask|know)\b/,
  /\bwhat (else )?would you like to (ask|know)\b/,
  /\bquestions (from|on) your (side|end)\b/,
  /\bthe floor is yours\b/,
  /есть (ли )?(у вас )?(какие-?(то|нибудь) )?вопросы/,
  /(ваши|какие у вас|остались ли) вопросы/,
  /хотите (что-?(то|нибудь) )?(спросить|узнать)/,
  /haben sie (noch )?fragen/,
  /¿?tienes (alguna|algunas) preguntas?/,
  /¿?tiene (alguna|algunas) preguntas?/,
]

export function isQuestionsForUs(text: string): boolean {
  const t = norm(text)
  // "Do you have any questions about the task?" is about the task, not an invitation.
  if (/questions? (about|on|regarding) (the |this )?(task|problem|exercise|requirements?|question)/.test(t)) return false
  return QUESTIONS_FOR_US.some((r) => r.test(t))
}

/** Open-ended design questions, where asking clarifying questions first is the senior move. */
const OPEN_DESIGN = [
  /\b(let'?s|let us|can you|could you|we'?ll|we will|i'?d like you to|i want you to)? ?design (a|an|the|our|me a)\b/,
  /\bhow would you (design|architect|build|scale)\b/,
  /\bsystem design\b/,
  /\b(walk me through|sketch) (the )?(architecture|design)\b/,
  /спроектиру(й|йте)/,
  /как бы вы (спроектировали|построили|масштабировали)/,
  /\bdiseñ(a|e)\b/,
  /\bentwerfen sie\b/,
]

export function isOpenDesignPrompt(text: string): boolean {
  const t = norm(text)
  return OPEN_DESIGN.some((r) => r.test(t))
}

/** The conversation points at something on the screen. */
const SCREEN_CUES = [
  /\bas you can see\b/,
  /\bon (my|your|the) screen\b/,
  /\b(i'?m|i am|let me|i'?ll) (share|sharing)\b/,
  /\bcan you see (my|the) (screen|code|diagram|document|doc)\b/,
  /\b(this|that|the) (code|snippet|diagram|query|function|chart|slide|document|doc|editor|whiteboard)\b/,
  /\blook at (this|that|the)\b/,
  /\bon the (left|right|top|bottom)\b/,
  /\bline \d+\b/,
  /на экран/,
  /(видите|видно) (мой|экран|код)/,
  /посмотрите на/,
  /(этот|этой|эту) (код|диаграмм|схем|функци)/,
]

export function refersToScreen(text: string): boolean {
  const t = norm(text)
  return SCREEN_CUES.some((r) => r.test(t))
}
