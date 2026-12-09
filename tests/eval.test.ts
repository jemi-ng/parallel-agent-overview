import { expect, test } from 'claude-code/testing'
import { formatEval, runEval, type EvalReply } from '../hooks/core/eval'
import { EVAL_CASES, EVAL_THEMES, EVAL_TODAY } from '../evals/themes'

const RULES = '- Quick one-off questions go under Learning.'

/** The case a prompt was built from, by its name line. */
const caseOf = (prompt: string) => EVAL_CASES.find(c => prompt.includes(`Name: ${c.input.name}\n`))

/** A model that answers every case as expected, spending 100 in and 10 out. */
async function perfect(prompt: string): Promise<EvalReply> {
  const c = caseOf(prompt)!
  return { isAnswered: true, text: JSON.stringify({ theme: c.expectTheme, due: c.expectDue ?? null }), usage: { input_tokens: 100, output_tokens: 10 } }
}

test('the set: 20 cases over 5 sections, 6 with a deadline, all asked on the same day', () => {
  expect(EVAL_CASES.length).toBe(20)
  expect(EVAL_THEMES.length).toBe(5)
  expect(new Set(EVAL_CASES.map(c => c.expectTheme))).toEqual(new Set(EVAL_THEMES))
  expect(EVAL_CASES.filter(c => c.expectDue).length).toBe(6)
  expect(EVAL_CASES.every(c => c.input.today === EVAL_TODAY && c.input.project)).toBe(true)
  expect(new Set(EVAL_CASES.map(c => c.input.name)).size).toBe(20)
})

test('expected answers: 100% sections and deadlines, no failures, tokens summed', async () => {
  const r = await runEval(perfect, RULES)
  expect(r).toEqual({ themeAccuracy: 1, dueAccuracy: 1, failures: [], tokens: 2200 })
})

test('every prompt lists the five sections; only the with-rules run carries the rules', async () => {
  const seen: string[] = []
  const record = (p: string) => { seen.push(p); return perfect(p) }
  await runEval(record, null)
  expect(seen.length).toBe(20)
  expect(seen.every(p => EVAL_THEMES.every(t => p.includes(`- ${t}\n`)))).toBe(true)
  expect(seen.some(p => p.includes(RULES) || p.includes("User's rules"))).toBe(false)
  seen.length = 0
  await runEval(record, RULES)
  expect(seen.length).toBe(20)
  expect(seen.every(p => p.includes(`User's rules\n${RULES}`))).toBe(true)
})

test('a model that throws or does not answer counts as wrong, without throwing', async () => {
  let n = 0
  const flaky = async (p: string): Promise<EvalReply> => {
    n++
    if (n % 2) throw new Error('blocked')
    return { isAnswered: false }
  }
  const r = await runEval(flaky, RULES)
  expect(r.themeAccuracy).toBe(0)
  expect(r.dueAccuracy).toBe(0)
  expect(r.failures.length).toBe(20)
  expect(r.failures[0]).toBe('#1 expected Job hunt (2026-12-11), got (no answer) (none)')
  expect(r.tokens).toBe(0)
})

test('a null theme is reported as unclear', async () => {
  const r = await runEval(async () => ({ isAnswered: true, text: '{"theme": null, "due": null}' }), null)
  expect(r.failures[1]).toBe('#2 expected Job hunt (none), got (unclear) (none)')
  expect(r.tokens).toBeNull()
})

test('report: both runs with sections, deadlines and tokens, and PASS at 100% with rules', async () => {
  const r = await runEval(perfect, RULES)
  const text = formatEval(r, r)
  expect(text).toContain('Without rules')
  expect(text).toContain('With the example rules')
  expect(text).toContain('Section accuracy: 100%')
  expect(text).toContain('Deadline accuracy: 100%')
  expect(text).toContain('Tokens: 2,200')
  expect(text).not.toContain('theme')
  expect(text.split('\n').at(-1)).toBe('PASS')
})

test('report: all wrong is FAIL, with each failure listed', async () => {
  const wrong = async (): Promise<EvalReply> => ({ isAnswered: true, text: '{"theme": "Gardening", "due": "2030-01-01"}' })
  const r = await runEval(wrong, RULES)
  expect(r.themeAccuracy).toBe(0)
  const text = formatEval(r, r)
  expect(text).toContain('Section accuracy: 0%')
  expect(text).toContain('Tokens: unavailable')
  expect(text).toContain('#20 expected Learning (none), got Gardening (2030-01-01)')
  expect(text.split('\n').at(-1)).toBe('FAIL')
})

test('report: the bar is 85% with rules; the no-rules run does not count', async () => {
  const run = (themeAccuracy: number) => ({ themeAccuracy, dueAccuracy: 1, failures: [], tokens: null })
  expect(formatEval(run(0), run(0.85)).split('\n').at(-1)).toBe('PASS')
  expect(formatEval(run(1), run(0.8)).split('\n').at(-1)).toBe('FAIL')
})

test('at most 4 calls are in flight at once', async () => {
  let live = 0
  let most = 0
  const slow = async (p: string) => {
    live++; most = Math.max(most, live)
    for (let i = 0; i < 5; i++) await Promise.resolve()
    live--
    return perfect(p)
  }
  await runEval(slow, null)
  expect(most).toBeLessThan(5)
  expect(most).toBeGreaterThan(0)
})
