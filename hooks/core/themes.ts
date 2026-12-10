/** Pure core of auto-themes: build the Haiku prompt, parse its reply strictly, score an eval. */

export type ThemeInput = { name: string; project: string; firstPrompt?: string; today: string }
export type ThemeAnswer = { theme: string; due?: string; isUnclear?: true }
export type EvalCase = { input: ThemeInput; expectTheme: string; expectDue?: string }

const NAME_MAX = 200
const FIRST_PROMPT_MAX = 500
const THEME_MAX = 40
const THEME_MAX_WORDS = 3

export function buildThemePrompt(input: ThemeInput, themes: string[], rules: string | null): string {
  const lines = [
    'Sort a Claude session into a theme, like an epic in Jira, and find its deadline if one is stated.',
    `Reply with exactly one line of JSON and nothing else: {"theme": "...", "due": "YYYY-MM-DD" | null}`,
    '',
    'Existing themes:',
    ...(themes.length ? themes.map(t => `- ${t}`) : ['(none yet)']),
    '',
    `Reuse an existing theme when it fits. Otherwise coin a new one of at most ${THEME_MAX_WORDS} words in sentence case, about what the work is: never a catch-all like "Misc" or "Unclassified".`,
    'If the session says too little to tell what it is about, reply with "theme": null.',
    `For "due", resolve relative dates ("Friday", "next week", "by Jan 15") against today; today is ${input.today}. If no deadline is stated, use "due": null.`,
  ]
  if (rules && rules.trim()) lines.push('', "User's rules", rules)
  lines.push('', 'Session:', `Name: ${input.name.slice(0, NAME_MAX)}`, `Project: ${input.project}`)
  if (input.firstPrompt) lines.push(`First prompt: ${input.firstPrompt.slice(0, FIRST_PROMPT_MAX)}`)
  return lines.join('\n')
}

const squash = (s: string) => s.trim().replace(/\s+/g, ' ')

function isRealDate(y: number, m: number, d: number): boolean {
  if (m < 1 || m > 12 || d < 1) return false
  const leap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]
  return d <= days[m - 1]
}

const pad = (n: number, w: number) => String(n).padStart(w, '0')

/** `YYYY-MM-DD` that is a real calendar date, else null. */
function isoDate(s: unknown): string | null {
  if (typeof s !== 'string') return null
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s)
  if (!m) return null
  return isRealDate(+m[1], +m[2], +m[3]) ? s : null
}

/** The first balanced-looking `{…}` in the text that parses as a JSON object. */
function firstJsonObject(text: string): Record<string, unknown> | null {
  for (let start = text.indexOf('{'); start !== -1; start = text.indexOf('{', start + 1)) {
    for (let end = text.indexOf('}', start); end !== -1; end = text.indexOf('}', end + 1)) {
      try {
        const v = JSON.parse(text.slice(start, end + 1))
        if (v && typeof v === 'object' && !Array.isArray(v)) return v as Record<string, unknown>
      } catch { /* try a longer slice */ }
    }
  }
  return null
}

export function parseThemeReply(text: string, themes: string[], fallback: string): ThemeAnswer {
  const obj = firstJsonObject(text)
  if (obj && obj.theme === null) return { theme: fallback, isUnclear: true }
  if (!obj || typeof obj.theme !== 'string') return { theme: fallback }
  const cleaned = squash(obj.theme).slice(0, THEME_MAX).trim()
  if (!cleaned) return { theme: fallback }
  const key = cleaned.toLowerCase()
  const existing = themes.find(t => squash(t).toLowerCase() === key)
  let theme: string
  if (existing !== undefined) theme = existing
  else if (cleaned.split(' ').length > THEME_MAX_WORDS) return { theme: fallback }
  else theme = cleaned.charAt(0).toUpperCase() + cleaned.slice(1)
  const due = isoDate(obj.due)
  return due ? { theme, due } : { theme }
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
const MONTH_NAMES = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december']

function monthIndex(word: string): number {
  const w = word.toLowerCase()
  const i = MONTH_NAMES.indexOf(w)
  if (i !== -1) return i + 1
  if (w.length === 3) return MONTHS.indexOf(w) + 1 // 0 when unknown
  return 0
}

/** A typed deadline (`Dec 20`, `20 Dec`, `December 20`, `2026-12-20`) as ISO; month-day forms give the next occurrence on or after `today`. */
export function parseDeadline(text: string, today: string): string | null {
  const s = text.trim()
  if (!s) return null
  const iso = isoDate(s)
  if (iso) return iso
  const m = /^([A-Za-z]+)\s+(\d{1,2})$/.exec(s) ?? /^(\d{1,2})\s+([A-Za-z]+)$/.exec(s)
  if (!m) return null
  const [word, num] = /^\d/.test(m[1]) ? [m[2], m[1]] : [m[1], m[2]]
  const month = monthIndex(word)
  const day = +num
  const t = /^(\d{4})-\d{2}-\d{2}$/.exec(today)
  if (!month || !t) return null
  for (let y = +t[1]; y <= +t[1] + 8; y++) {
    if (!isRealDate(y, month, day)) continue
    const candidate = `${pad(y, 4)}-${pad(month, 2)}-${pad(day, 2)}`
    if (candidate >= today) return candidate
  }
  return null
}

export function scoreEval(cases: EvalCase[], answers: ThemeAnswer[]): { themeAccuracy: number; dueAccuracy: number; failures: string[] } {
  let themeOk = 0
  let dueTotal = 0
  let dueOk = 0
  const failures: string[] = []
  cases.forEach((c, i) => {
    const a = answers[i] ?? { theme: '' }
    const themeMatch = a.theme.toLowerCase() === c.expectTheme.toLowerCase()
    if (themeMatch) themeOk++
    const dueRelevant = c.expectDue !== undefined || a.due !== undefined
    const dueMatch = c.expectDue === a.due
    if (dueRelevant) { dueTotal++; if (dueMatch) dueOk++ }
    if (!themeMatch || (dueRelevant && !dueMatch)) {
      failures.push(`#${i + 1} expected ${c.expectTheme} (${c.expectDue ?? 'none'}), got ${a.theme} (${a.due ?? 'none'})`)
    }
  })
  return {
    themeAccuracy: cases.length ? themeOk / cases.length : 1,
    dueAccuracy: dueTotal ? dueOk / dueTotal : 1,
    failures,
  }
}

/** What `theme:<sessionId>` holds. `fallback` is the project label after a failed answer, tried again until `attempts` reaches 3. */
export type ThemeEntry = { theme: string; source: 'auto' | 'manual' | 'fallback' | 'group'; attempts?: number }
/** What `themeDue:<theme>` holds. A hand-set clear stays as `cleared` so an extracted date can't bring it back. */
export type ThemeDue = { due: string; source: 'auto' | 'manual' } | { cleared: true; source: 'manual' }

export type ThemeState = {
  /** Each session's theme, by session id. */
  themes: Record<string, ThemeEntry>
  /** Each theme's deadline entry, by theme name. */
  dues: Record<string, ThemeDue>
}

export const MAX_ATTEMPTS = 3
const SOURCES = ['auto', 'manual', 'fallback', 'group']

export function parseThemeEntry(v: unknown): ThemeEntry | null {
  const o = v as Record<string, unknown> | null
  if (!o || typeof o !== 'object' || typeof o.theme !== 'string' || !o.theme || !SOURCES.includes(o.source as string)) return null
  const entry: ThemeEntry = { theme: o.theme, source: o.source as ThemeEntry['source'] }
  if (typeof o.attempts === 'number') entry.attempts = o.attempts
  return entry
}

export function parseThemeDue(v: unknown): ThemeDue | null {
  const o = v as Record<string, unknown> | null
  if (!o || typeof o !== 'object') return null
  if (o.cleared === true) return { cleared: true, source: 'manual' }
  const due = isoDate(o.due)
  if (!due || (o.source !== 'auto' && o.source !== 'manual')) return null
  return { due, source: o.source }
}

/** The date a theme's deadline stands at, or undefined when none or cleared. */
export const dueDate = (d: ThemeDue | null | undefined): string | undefined => (d && 'due' in d ? d.due : undefined)

/** No theme yet, or a fallback still worth another try. A hand-set theme is never unthemed. */
export const isUnthemed = (e: ThemeEntry | null | undefined): boolean =>
  !e || (e.source === 'fallback' && (e.attempts ?? 0) < MAX_ATTEMPTS)

/**
 * What to store for an extracted date, or null to leave the deadline as it is:
 * nothing over a hand-set (or hand-cleared) deadline, and of two extracted dates the sooner.
 */
export function autoDue(held: ThemeDue | null, due: string): ThemeDue | null {
  if (held?.source === 'manual') return null
  const at = dueDate(held)
  if (at && at <= due) return null
  return { due, source: 'auto' }
}

/** A typed theme name: spaces squashed, at most 40 characters, an existing theme's spelling when only case differs. */
export function normalizeThemeName(text: string, themes: string[]): string | null {
  const cleaned = squash(text).slice(0, THEME_MAX).trim()
  if (!cleaned) return null
  const key = cleaned.toLowerCase()
  return themes.find(t => squash(t).toLowerCase() === key) ?? cleaned
}

/** A skill file's text without its leading YAML frontmatter, trimmed. */
export function stripFrontmatter(text: string): string {
  const m = /^---\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)/.exec(text)
  return (m ? text.slice(m[0].length) : text).trim()
}

/** The local calendar date of `now`, `YYYY-MM-DD`. */
export function localDay(now: number): string {
  const d = new Date(now)
  return `${pad(d.getFullYear(), 4)}-${pad(d.getMonth() + 1, 2)}-${pad(d.getDate(), 2)}`
}

/** `YYYY-MM` moved by `delta` months. */
export function shiftMonth(month: string, delta: number): string {
  const total = +month.slice(0, 4) * 12 + (+month.slice(5, 7) - 1) + delta
  return `${pad(Math.floor(total / 12), 4)}-${pad((total % 12 + 12) % 12 + 1, 2)}`
}

/** A month as six Sunday-first weeks of ISO dates, the first and last padded with the months around it. */
export function monthGrid(month: string): string[][] {
  const first = new Date(Date.UTC(+month.slice(0, 4), +month.slice(5, 7) - 1, 1))
  const start = Date.UTC(first.getUTCFullYear(), first.getUTCMonth(), 1 - first.getUTCDay())
  const day = (i: number) => new Date(start + i * 86_400_000).toISOString().slice(0, 10)
  return Array.from({ length: 6 }, (_, w) => Array.from({ length: 7 }, (_, d) => day(w * 7 + d)))
}
