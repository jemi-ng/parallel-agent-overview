import { expect, test } from 'claude-code/testing'
import { HEARTBEAT_MS, buildStatus, shouldWrite, statusBody } from '../hooks/core/inbox-status'
import { DEFAULT_PREFS, type Prefs } from '../hooks/core/prefs'
import type { BoardSession, Snapshot } from '../hooks/core/types'

const s = (id: string, column: BoardSession['column'], extra: Partial<BoardSession> = {}): BoardSession =>
  ({ id, name: id, cwd: '/x', kind: 'interactive', surface: 'desktop', column, isUnknown: false, since: 100, ...extra })
const prefs = (p: Partial<Prefs> = {}): Prefs => ({ ...DEFAULT_PREFS, ...p })
const snap = (sessions: BoardSession[], projects: Snapshot['projects'] = {}): Snapshot => ({ at: 1, sessions, projects })
const noDue = () => undefined
const NOW = 10_000_000

test('builds version 1 with the write time', () => {
  const out = buildStatus(snap([]), prefs(), noDue, NOW)
  expect(out).toEqual({ version: 1, at: NOW, needs: [], working: [], done: 0 })
})

test('snoozed and cleared sessions are left out', () => {
  const p = prefs({ snoozed: { z: { until: NOW + 60_000, column: 'needs' } }, clearedDone: { c: 500 } })
  const out = buildStatus(snap([s('z', 'needs'), s('c', 'done'), s('n', 'needs')]), p, noDue, NOW)
  expect(out.needs.map(r => r.id)).toEqual(['n'])
  expect(out.done).toBe(0)
})

test('a needs session marked done counts as done; a reply after reviewFrom needs you', () => {
  const p = prefs({ markedDone: { m: 200 }, reviewFrom: 50 })
  const out = buildStatus(snap([s('m', 'needs', { since: 100 }), s('r', 'done', { since: 100 })]), p, noDue, NOW)
  expect(out.needs.map(r => r.id)).toEqual(['r'])
  expect(out.done).toBe(1)
})

test('needs order follows deadline first, then the longest wait', () => {
  const dues: Record<string, string> = { b: '2026-12-20', c: '2026-12-12' }
  const rows = [s('a', 'needs', { since: 10 }), s('b', 'needs', { since: 30 }), s('c', 'needs', { since: 40 }), s('d', 'needs', { since: 5 })]
  const out = buildStatus(snap(rows), prefs(), x => dues[x.id], NOW)
  expect(out.needs.map(r => r.id)).toEqual(['c', 'b', 'd', 'a'])
})

test('needs order under Waiting time is the longest wait first', () => {
  const dues: Record<string, string> = { b: '2026-12-12' }
  const rows = [s('a', 'needs', { since: 10 }), s('b', 'needs', { since: 30 }), s('d', 'needs', { since: 5 })]
  const out = buildStatus(snap(rows), prefs({ sortBy: 'waiting' }), x => dues[x.id], NOW)
  expect(out.needs.map(r => r.id)).toEqual(['d', 'a', 'b'])
})

test('working is oldest first and done is a count', () => {
  const out = buildStatus(snap([s('w1', 'working', { since: 50 }), s('w2', 'working', { since: 20 }), s('d1', 'done'), s('d2', 'done')]), prefs(), noDue, NOW)
  expect(out.working.map(r => r.id)).toEqual(['w2', 'w1'])
  expect(out.done).toBe(2)
})

test('a desktop chat opens by link; anything else copies the resume command', () => {
  const out = buildStatus(snap([s('a', 'needs', { localId: 'local_x' }), s('b', 'needs', { surface: 'terminal', since: 200 })]), prefs(), noDue, NOW)
  expect(out.needs[0]!.open).toEqual({ kind: 'url', value: 'claude://claude.ai/epitaxy/local_x' })
  expect(out.needs[1]!.open).toEqual({ kind: 'copy', value: 'claude --resume b' })
})

test('detail is the question, else the wrap-up summary, else absent', () => {
  const rows = [
    s('p', 'needs', { since: 1, waitingFor: 'permission prompt', waitingDetail: 'Bash: npm test' }),
    s('w', 'needs', { since: 2, summary: 'Finished the restyle' }),
    s('n', 'needs', { since: 3 }),
  ]
  const out = buildStatus(snap(rows), prefs(), noDue, NOW)
  expect(out.needs.map(r => r.detail)).toEqual(['Allow npm test?', 'Finished the restyle', undefined])
  expect('detail' in out.needs[2]!).toBe(false)
})

test('detail is one line, capped at 200 characters', () => {
  const long = 'x'.repeat(500)
  const out = buildStatus(snap([s('a', 'needs', { since: 1, summary: 'line one\nline two' }), s('b', 'needs', { since: 2, summary: long })]), prefs(), noDue, NOW)
  expect(out.needs[0]!.detail).toBe('line one line two')
  expect([...out.needs[1]!.detail!].length).toBe(200)
})

test('names are one line too', () => {
  const out = buildStatus(snap([s('a', 'needs', { name: 'Fix\nthe test' })]), prefs(), noDue, NOW)
  expect(out.needs[0]!.name).toBe('Fix the test')
})

test('project and surface are left out when unknown', () => {
  const out = buildStatus(snap(
    [s('a', 'needs', { since: 1 }), s('b', 'needs', { since: 2, surface: null })],
    { a: { key: '/code/app', label: 'app' }, b: { key: 'none', label: 'No folder' } },
  ), prefs(), noDue, NOW)
  expect(out.needs[0]!).toMatchObject({ project: 'app', surface: 'desktop' })
  expect('project' in out.needs[1]!).toBe(false)
  expect('surface' in out.needs[1]!).toBe(false)
})

test('statusBody leaves out the write time', () => {
  const a = buildStatus(snap([s('a', 'needs')]), prefs(), noDue, NOW)
  const b = buildStatus(snap([s('a', 'needs')]), prefs(), noDue, NOW + 5_000)
  expect(statusBody(a)).toBe(statusBody(b))
  expect(statusBody(a).includes(String(NOW))).toBe(false)
})

test('shouldWrite: first time, on change, and on the 20 s heartbeat', () => {
  expect(HEARTBEAT_MS).toBe(20_000)
  expect(shouldWrite(null, 0, 'x', NOW)).toBe(true)
  expect(shouldWrite('x', NOW, 'y', NOW + 1)).toBe(true)
  expect(shouldWrite('x', NOW, 'x', NOW + 19_999)).toBe(false)
  expect(shouldWrite('x', NOW, 'x', NOW + 20_000)).toBe(true)
})
