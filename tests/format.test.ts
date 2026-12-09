import { expect, test } from 'claude-code/testing'
import { ageLabel, dueLabel, ringFill, waitTone, stateLabel, truncate, waitingText } from '../hooks/core/format'
import type { BoardSession } from '../hooks/core/types'

const MIN = 60_000
const now = new Date(2026, 11, 7, 15, 0).getTime()
const sess = (o: Partial<BoardSession> = {}): BoardSession => ({
  id: 's1', name: 'x', cwd: '/x', kind: 'interactive', surface: 'terminal',
  column: 'working', isUnknown: false, since: now, ...o,
})

test('stateLabel per column', () => {
  expect(stateLabel(sess({ column: 'needs', since: now - 12 * MIN }), now)).toBe('waiting 12 min')
  expect(stateLabel(sess({ column: 'working', since: now - 4 * MIN }), now)).toBe('running 4 min')
  expect(stateLabel(sess({ column: 'done', since: now - 3 * MIN }), now)).toBe('finished 3 min ago')
})

test('stateLabel hours round down, under a minute is 1 min', () => {
  expect(stateLabel(sess({ column: 'done', since: now - 150 * MIN }), now)).toBe('finished 2 h ago')
  expect(stateLabel(sess({ column: 'done', since: now - 60 * MIN }), now)).toBe('finished 1 h ago')
  expect(stateLabel(sess({ column: 'working', since: now - 59 * MIN }), now)).toBe('running 59 min')
  expect(stateLabel(sess({ column: 'needs', since: now - 5_000 }), now)).toBe('waiting 1 min')
  expect(stateLabel(sess({ column: 'working', since: now + 5_000 }), now)).toBe('running 1 min')
})

test('dueLabel', () => {
  expect(dueLabel(undefined, now)).toBeNull()
  expect(dueLabel('2026-12-07', now)).toEqual({ text: 'due today', isSoon: true })
  expect(dueLabel('2026-12-08', now)).toEqual({ text: 'due in 1 day', isSoon: true })
  expect(dueLabel('2026-12-10', now)).toEqual({ text: 'due in 3 days', isSoon: true })
  expect(dueLabel('2026-12-11', now)).toEqual({ text: 'due Dec 11', isSoon: false })
  expect(dueLabel('2026-12-06', now)).toEqual({ text: 'overdue', isSoon: true })
  expect(dueLabel('2027-01-02', now)).toEqual({ text: 'due Jan 2', isSoon: false })
})

test('dueLabel uses local calendar days, late evening is still today', () => {
  const late = new Date(2026, 11, 7, 23, 59).getTime()
  expect(dueLabel('2026-12-07', late)).toEqual({ text: 'due today', isSoon: true })
  expect(dueLabel('2026-12-08', late)?.text).toBe('due in 1 day')
})

test('truncate', () => {
  expect(truncate('short', 30)).toBe('short')
  const long = 'Allow git push --force-with-lease origin feat/claude-usage-bar?'
  const out = truncate(long, 30)
  expect([...out].length).toBe(30)
  expect(out.endsWith('…')).toBe(true)
  expect(truncate('a\nb\r\nc', 30)).toBe('a b c')
  expect(truncate('abcdef', 6)).toBe('abcdef')
  expect(truncate('abcdefg', 6)).toBe('abcde…')
  expect([...truncate('😀😀😀😀', 3)].length).toBe(3)
})

test('waitingText', () => {
  const n = (o: Partial<BoardSession>) => sess({ column: 'needs', ...o })
  expect(waitingText(n({ waitingFor: 'permission prompt', waitingDetail: 'Bash: git push' }))).toBe('Allow git push?')
  expect(waitingText(n({ waitingFor: 'permission prompt', waitingDetail: 'something odd' }))).toBe('Allow something odd?')
  expect(waitingText(n({ waitingFor: 'input needed', waitingDetail: 'Which db?' }))).toBe('"Which db?"')
  expect(waitingText(n({ waitingFor: 'dialog open' }))).toBe('dialog open')
  expect(waitingText(n({ waitingFor: 'permission prompt' }))).toBe('permission prompt')
  expect(waitingText(n({}))).toBeNull()
  expect(waitingText(sess({ column: 'working', waitingFor: 'dialog open' }))).toBeNull()
})

test('ageLabel units', () => {
  expect(ageLabel(now, now, 'needs')).toBe('1 min')
  expect(ageLabel(now - 25 * MIN, now, 'needs')).toBe('25 min')
  expect(ageLabel(now - 59 * MIN, now, 'needs')).toBe('59 min')
  expect(ageLabel(now - 60 * MIN, now, 'working')).toBe('1 h')
  expect(ageLabel(now - 150 * MIN, now, 'working')).toBe('2 h')
  expect(ageLabel(now - 25 * 60 * MIN, now, 'working')).toBe('1 d')
  expect(ageLabel(now - 40 * MIN, now, 'done')).toBe('40 min ago')
  expect(ageLabel(now - 50 * 60 * MIN, now, 'done')).toBe('2 d ago')
})

test('waitTone and ringFill at the edges', () => {
  expect(waitTone(now - 29 * MIN, now)).toBe('warning')
  expect(waitTone(now - 30 * MIN, now)).toBe('error')
  expect(ringFill(now - 30 * MIN, now)).toBe(0.5)
  expect(ringFill(now - 60 * MIN, now)).toBe(1)
  expect(ringFill(now - 90 * MIN, now)).toBe(1)
  expect(ringFill(now, now)).toBe(0)
})
