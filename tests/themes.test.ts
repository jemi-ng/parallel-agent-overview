import { expect, test } from 'claude-code/testing'
import { buildThemePrompt, parseDeadline, parseThemeReply, scoreEval, type EvalCase, type ThemeInput } from '../hooks/core/themes'

const input: ThemeInput = { name: 'Grab application', project: 'jobs', firstPrompt: 'Help with my CV, due Jan 15', today: '2026-12-09' }

test('prompt asks for one line of JSON, lists themes, and anchors dates to today', () => {
  const p = buildThemePrompt(input, ['Job hunt', 'YouTube'], null)
  expect(p).toContain('one line of JSON')
  expect(p).toContain('{"theme": "...", "due": "YYYY-MM-DD" | null}')
  expect(p).toContain('- Job hunt')
  expect(p).toContain('- YouTube')
  expect(p).toContain('today is 2026-12-09')
  expect(p).toContain('"due": null')
  expect(p).toContain('Grab application')
  expect(p).toContain('jobs')
  expect(p).toContain('Help with my CV, due Jan 15')
})

test('rules appear verbatim under User\'s rules only when given', () => {
  const rules = 'Anything about Grab → Job hunt\n  keep indent'
  expect(buildThemePrompt(input, [], rules)).toContain(`User's rules\n${rules}`)
  expect(buildThemePrompt(input, [], null)).not.toContain("User's rules")
  expect(buildThemePrompt(input, [], '  \n')).not.toContain("User's rules")
})

test('prompt caps firstPrompt at 500 and name at 200, and notes no themes yet', () => {
  const p = buildThemePrompt({ ...input, name: 'n'.repeat(300), firstPrompt: 'f'.repeat(900) }, [], null)
  expect(p).toContain('n'.repeat(200))
  expect(p).not.toContain('n'.repeat(201))
  expect(p).toContain('f'.repeat(500))
  expect(p).not.toContain('f'.repeat(501))
  expect(p).toContain('(none yet)')
  expect(buildThemePrompt({ ...input, firstPrompt: undefined }, [], null)).not.toContain('First prompt')
})

test('parse: case and spacing variants map onto the existing spelling', () => {
  expect(parseThemeReply('Sure! {"theme":"job hunt","due":null}', ['Job hunt'], 'api')).toEqual({ theme: 'Job hunt' })
  expect(parseThemeReply('{"theme":"  JOB   hunt "}', ['Job hunt'], 'api')).toEqual({ theme: 'Job hunt' })
})

test('parse: junk, empty or missing theme falls back', () => {
  expect(parseThemeReply('no idea', ['Job hunt'], 'api')).toEqual({ theme: 'api' })
  expect(parseThemeReply('{"theme":"   "}', [], 'api')).toEqual({ theme: 'api' })
  expect(parseThemeReply('{"due":"2026-12-20"}', [], 'api')).toEqual({ theme: 'api' })
  expect(parseThemeReply('{"theme": 5}', [], 'api')).toEqual({ theme: 'api' })
  expect(parseThemeReply('{not json}', [], 'api')).toEqual({ theme: 'api' })
})

test('parse: a null theme means too little to go on: the fallback, marked unclear', () => {
  expect(parseThemeReply('{"theme": null, "due": null}', ['Job hunt'], 'api')).toEqual({ theme: 'api', isUnclear: true })
})

test('prompt says to answer null rather than coin a catch-all', () => {
  const p = buildThemePrompt({ name: 't-50', project: 'No folder', today: '2026-12-09' }, [], null)
  expect(p).toContain('"theme": null')
  expect(p).toContain('never a catch-all')
})

test('parse: new themes are sentence case, at most 3 words, 40 chars', () => {
  expect(parseThemeReply('{"theme":"tax filing"}', [], 'api')).toEqual({ theme: 'Tax filing' })
  expect(parseThemeReply('{"theme":"one two three"}', [], 'api')).toEqual({ theme: 'One two three' })
  expect(parseThemeReply('{"theme":"one two three four"}', [], 'api')).toEqual({ theme: 'api' })
  expect(parseThemeReply(`{"theme":"${'x'.repeat(60)}"}`, [], 'api')).toEqual({ theme: 'X'.concat('x'.repeat(39)) })
})

test('parse: tolerates code fences and prose; takes the first object', () => {
  expect(parseThemeReply('```json\n{"theme":"YouTube","due":"2026-12-20"}\n```', [], 'api')).toEqual({ theme: 'YouTube', due: '2026-12-20' })
  expect(parseThemeReply('{"theme":"A"} then {"theme":"B"}', [], 'api')).toEqual({ theme: 'A' })
})

test('parse: due kept only when a real YYYY-MM-DD date', () => {
  expect(parseThemeReply('{"theme":"A","due":"2026-02-30"}', [], 'x')).toEqual({ theme: 'A' })
  expect(parseThemeReply('{"theme":"A","due":"Dec 20"}', [], 'x')).toEqual({ theme: 'A' })
  expect(parseThemeReply('{"theme":"A","due":"2026-1-5"}', [], 'x')).toEqual({ theme: 'A' })
  expect(parseThemeReply('{"theme":"A","due":null}', [], 'x')).toEqual({ theme: 'A' })
  expect(parseThemeReply('{"theme":"A","due":"2028-02-29"}', [], 'x')).toEqual({ theme: 'A', due: '2028-02-29' })
})

test('parseDeadline: month-day forms give the next occurrence on or after today', () => {
  const t = '2026-12-09'
  expect(parseDeadline('Dec 20', t)).toBe('2026-12-20')
  expect(parseDeadline('20 Dec', t)).toBe('2026-12-20')
  expect(parseDeadline('December 20', t)).toBe('2026-12-20')
  expect(parseDeadline('  dEc 9 ', t)).toBe('2026-12-09')
  expect(parseDeadline('Dec 8', t)).toBe('2027-12-08')
  expect(parseDeadline('jan 15', t)).toBe('2027-01-15')
  expect(parseDeadline('15 september', t)).toBe('2027-09-15')
})

test('parseDeadline: ISO accepted; impossible or odd input is null', () => {
  const t = '2026-12-09'
  expect(parseDeadline('2026-12-20', t)).toBe('2026-12-20')
  expect(parseDeadline(' 2025-01-01 ', t)).toBe('2025-01-01')
  expect(parseDeadline('Feb 30', t)).toBeNull()
  expect(parseDeadline('2026-02-29', t)).toBeNull()
  expect(parseDeadline('soon', t)).toBeNull()
  expect(parseDeadline('', t)).toBeNull()
  expect(parseDeadline('Dec', t)).toBeNull()
  expect(parseDeadline('Dec 20 2026', t)).toBeNull()
  expect(parseDeadline('Foo 20', t)).toBeNull()
})

test('parseDeadline: Feb 29 rolls to the next leap year', () => {
  expect(parseDeadline('Feb 29', '2026-12-09')).toBe('2028-02-29')
  expect(parseDeadline('Feb 29', '2028-02-29')).toBe('2028-02-29')
})

const c = (expectTheme: string, expectDue?: string): EvalCase => ({ input, expectTheme, expectDue })

test('scoreEval: theme is case-insensitive; due is over cases where either side has one', () => {
  const r = scoreEval(
    [c('Job hunt', '2026-12-12'), c('YouTube'), c('API'), c('Tax')],
    [{ theme: 'job hunt', due: '2026-12-12' }, { theme: 'YouTube' }, { theme: 'api' }, { theme: 'Taxes', due: '2026-12-31' }],
  )
  expect(r.themeAccuracy).toBe(0.75)
  expect(r.dueAccuracy).toBe(0.5)
  expect(r.failures).toEqual(['#4 expected Tax (none), got Taxes (2026-12-31)'])
})

test('scoreEval: no due cases gives 1; failures are readable and 1-indexed', () => {
  const r = scoreEval([c('A'), c('B')], [{ theme: 'A' }, { theme: 'C' }])
  expect(r.dueAccuracy).toBe(1)
  expect(r.themeAccuracy).toBe(0.5)
  expect(r.failures).toEqual(['#2 expected B (none), got C (none)'])
  expect(scoreEval([c('Job hunt', '2026-12-12')], [{ theme: 'YouTube' }]).failures)
    .toEqual(['#1 expected Job hunt (2026-12-12), got YouTube (none)'])
  expect(scoreEval([], []).themeAccuracy).toBe(1)
})
