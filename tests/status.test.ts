import { expect, test } from 'claude-code/testing'
import { agents } from './fixtures/agents'
import { columnFor, mergeSessions } from '../hooks/core/status'
import type { AgentEntry, SessionRecord } from '../hooks/core/types'

const entry = (o: Partial<AgentEntry> = {}): AgentEntry => ({
  pid: 1, cwd: '/Users/me/code/x', kind: 'interactive', startedAt: 100,
  sessionId: 's1', name: 'x', status: 'idle', ...o,
})
const rec = (o: Partial<SessionRecord> = {}): SessionRecord => ({
  sessionId: 's1', status: 'idle', surface: 'terminal', stateSince: 150, updatedAt: 150, ...o,
})

test('record waiting → needs', () => {
  expect(columnFor(entry(), rec({ status: 'waiting', waitingFor: 'permission prompt' })))
    .toEqual({ column: 'needs', isUnknown: false })
})

test('background blocked → needs', () => {
  expect(columnFor(entry({ kind: 'background', status: 'idle', state: 'blocked' }), undefined))
    .toEqual({ column: 'needs', isUnknown: false })
})

test('background with only state blocked (no status) → needs', () => {
  expect(columnFor(entry({ kind: 'background', status: undefined, state: 'blocked' }), undefined))
    .toEqual({ column: 'needs', isUnknown: false })
})

test('busy → working', () => {
  expect(columnFor(entry({ status: 'busy' }), undefined)).toEqual({ column: 'working', isUnknown: false })
  expect(columnFor(entry({ status: 'idle' }), rec({ status: 'busy' }))).toEqual({ column: 'working', isUnknown: false })
})

test('idle after a turn → done', () => {
  expect(columnFor(entry(), rec({ status: 'idle', lastTurnCompletedAt: 1 })))
    .toEqual({ column: 'done', isUnknown: false })
})

test('idle with no record → done, unknown', () => {
  expect(columnFor(entry(), undefined)).toEqual({ column: 'done', isUnknown: true })
})

test('not in list → null', () => {
  expect(columnFor(undefined, undefined)).toBeNull()
  expect(columnFor(undefined, rec({ status: 'waiting' }))).toBeNull()
})

test('stale record (older than the entry) is ignored', () => {
  expect(columnFor(entry({ startedAt: 200, status: 'idle' }), rec({ status: 'waiting', updatedAt: 100 })))
    .toEqual({ column: 'done', isUnknown: true })
})

test('mergeSessions places the fixture sessions', () => {
  const list = agents
  const records: Record<string, SessionRecord> = {
    [list[0]!.sessionId]: rec({ sessionId: list[0]!.sessionId, status: 'waiting', waitingFor: 'permission prompt',
      surface: 'desktop', stateSince: 1500, updatedAt: 1600, firstPrompt: 'fix the thing' }),
    [list[1]!.sessionId]: rec({ sessionId: list[1]!.sessionId, status: 'idle', lastTurnCompletedAt: 2500,
      stateSince: 2600, updatedAt: 2600 }),
  }
  const out = mergeSessions(list, records, 9000)
  expect(out.map(s => [s.name, s.column, s.isUnknown, s.since])).toEqual([
    ['alpha main', 'needs', false, 1500],
    ['alpha tests', 'done', false, 2600],
    ['beta refactor', 'working', false, 3000],
    ['gamma nightly', 'needs', false, 4000],
    ['gamma lint', 'done', false, 5000],
  ])
  expect(out[0]).toMatchObject({ id: list[0]!.sessionId, surface: 'desktop', waitingFor: 'permission prompt', firstPrompt: 'fix the thing' })
})
