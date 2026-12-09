/** Pure core of `/inbox eval`: ask the model about every made-up case, score it, report it. */
import { EVAL_CASES, EVAL_THEMES } from '../../evals/themes'
import { buildThemePrompt, parseThemeReply, scoreEval, type EvalCase, type ThemeAnswer } from './themes'

/** What one model call gave back; `usage` is absent where the host reports none. */
export type EvalReply =
  | { isAnswered: true; text: string; usage?: { input_tokens: number; output_tokens: number } }
  | { isAnswered: false }

/** One run over the set. `tokens` is null when any answered call did not report its usage. */
export type EvalRun = { themeAccuracy: number; dueAccuracy: number; failures: string[]; tokens: number | null }

/** Section accuracy with the example rules must reach this for `PASS`. */
export const PASS_BAR = 0.85
/** Calls in flight at once. */
const IN_FLIGHT = 4

const NO_ANSWER = '(no answer)'
const UNCLEAR = '(unclear)'

/** Run `fn` over `items`, at most `limit` at a time, keeping their order. */
async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length)
  let next = 0
  const worker = async () => {
    while (next < items.length) {
      const i = next++
      out[i] = await fn(items[i] as T)
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker))
  return out
}

/**
 * Ask `complete` to sort every case, offered `themes` as the existing sections and `rules` as the
 * user's rules, and score the answers. A call that throws, does not answer or cannot be parsed
 * counts as wrong.
 */
export async function runEval(
  complete: (prompt: string) => Promise<EvalReply>,
  rules: string | null,
  cases: EvalCase[] = EVAL_CASES,
  themes: string[] = EVAL_THEMES,
): Promise<EvalRun> {
  let tokens: number | null = 0
  const answers = await mapLimit(cases, IN_FLIGHT, async (c): Promise<ThemeAnswer> => {
    let reply: EvalReply
    try {
      reply = await complete(buildThemePrompt(c.input, themes, rules))
    } catch {
      return { theme: NO_ANSWER }
    }
    if (!reply?.isAnswered) return { theme: NO_ANSWER }
    const u = reply.usage
    tokens = u && tokens !== null ? tokens + u.input_tokens + u.output_tokens : null
    const a = parseThemeReply(String(reply.text), themes, NO_ANSWER)
    return a.isUnclear ? { theme: UNCLEAR } : a
  })
  return { ...scoreEval(cases, answers), tokens }
}

const pct = (x: number) => `${Math.round(x * 100)}%`

function runLines(title: string, r: EvalRun): string[] {
  return [
    title,
    `Section accuracy: ${pct(r.themeAccuracy)}`,
    `Deadline accuracy: ${pct(r.dueAccuracy)}`,
    `Tokens: ${r.tokens === null ? 'unavailable' : r.tokens.toLocaleString('en-US')}`,
    ...(r.failures.length ? ['Failures:', ...r.failures.map(f => `  ${f}`)] : ['Failures: none']),
  ]
}

/** The plain-text report: both runs, then `PASS` or `FAIL` on the with-rules section accuracy. */
export function formatEval(noRules: EvalRun, withRules: EvalRun): string {
  return [
    ...runLines('Without rules', noRules),
    '',
    ...runLines('With the example rules', withRules),
    '',
    `Pass bar: section accuracy with rules of at least ${pct(PASS_BAR)}.`,
    withRules.themeAccuracy >= PASS_BAR ? 'PASS' : 'FAIL',
  ].join('\n')
}
