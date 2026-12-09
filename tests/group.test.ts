import { expect, test } from 'claude-code/testing'
import { groupSessions, projectFor, sortRows } from '../hooks/core/group'
import type { BoardSession } from '../hooks/core/types'

const NOW = Date.parse('2026-12-07T12:00:00Z')
const s = (o: Partial<BoardSession> = {}): BoardSession => ({
  id: 's1', name: 'x', cwd: '/Users/me/code/x', kind: 'interactive', surface: 'terminal',
  column: 'working', isUnknown: false, since: 100, ...o,
})

test('scratch workspace → No folder', () => {
  const p = '/Users/me/Library/Application Support/Claude/scratch-workspaces/aaa/bbb/scratch-2026-12-07-abc123'
  expect(projectFor(p, null)).toEqual({ key: 'none', label: 'No folder' })
  expect(projectFor(p, '/Users/me/code/x')).toEqual({ key: 'none', label: 'No folder' })
})

test('temp folders → No folder', () => {
  for (const p of ['/private/var/folders/y2/abc123/T', '/private/var/folders/y2/abc123/T/run-1', '/var/folders/y2/abc123/T', '/tmp/x', '/private/tmp/x']) {
    expect(projectFor(p, null)).toEqual({ key: 'none', label: 'No folder' })
  }
  expect(projectFor('/Users/me/tmp/x', null)).toEqual({ key: '/Users/me/tmp/x', label: 'x' })
  // A home folder is no project either, even when it is a git repo (dotfiles); a folder inside it is.
  for (const home of ['/Users/me', '/Users/me/', '/home/me', '/root']) {
    expect(projectFor(home, null)).toEqual({ key: 'none', label: 'No folder' })
  }
  expect(projectFor('/Users/me/notes', '/Users/me')).toEqual({ key: 'none', label: 'No folder' })
  expect(projectFor('/Users/me/notes', null)).toEqual({ key: '/Users/me/notes', label: 'notes' })
  expect(projectFor('/Users', null)).toEqual({ key: '/Users', label: 'Users' })
})

test('two cwds in one repo share a key', () => {
  const a = projectFor('/Users/me/code/x/src', '/Users/me/code/x')
  const b = projectFor('/Users/me/code/x/tests', '/Users/me/code/x')
  expect(a).toEqual({ key: '/Users/me/code/x', label: 'x' })
  expect(b.key).toBe(a.key)
  expect(projectFor('/Users/me/code/y', null)).toEqual({ key: '/Users/me/code/y', label: 'y' })
})

const due = (m: Record<string, string | undefined>) => (x: BoardSession) => m[x.id]

test('sortRows: soonest deadline, no deadline last, then oldest since', () => {
  const rows = [
    s({ id: 'none-new', since: 300 }),
    s({ id: 'late', since: 100 }),
    s({ id: 'none-old', since: 200 }),
    s({ id: 'soon', since: 500 }),
    s({ id: 'soon-older', since: 400 }),
  ]
  const out = sortRows(rows, due({ late: '2026-12-20', soon: '2026-12-08', 'soon-older': '2026-12-08' }), NOW)
  expect(out.map(r => r.id)).toEqual(['soon-older', 'soon', 'late', 'none-old', 'none-new'])
})

test('sortRows does not mutate input', () => {
  const rows = [s({ id: 'b', since: 2 }), s({ id: 'a', since: 1 })]
  sortRows(rows, () => undefined, NOW)
  expect(rows.map(r => r.id)).toEqual(['b', 'a'])
})

const theme = (m: Record<string, { key: string; label: string; due?: string }>) => (x: BoardSession) => m[x.id]
const project = (x: BoardSession) => projectFor(x.cwd, null)

test('by status → one group "all"', () => {
  const g = groupSessions([s({ id: 'a' }), s({ id: 'b', column: 'needs' })], 'status',
    { project, theme: () => ({ key: 't', label: 'T' }) }, NOW)
  expect(g).toHaveLength(1)
  expect(g[0].key).toBe('all')
  expect(g[0].rows.needs.map(r => r.id)).toEqual(['b'])
  expect(g[0].rows.working.map(r => r.id)).toEqual(['a'])
  expect(g[0].rows.done).toEqual([])
})

test('groups ordered by soonest deadline, then needs count, then label', () => {
  const sessions = [
    s({ id: 'a1' }), s({ id: 'b1', column: 'needs' }), s({ id: 'b2', column: 'needs' }),
    s({ id: 'c1' }), s({ id: 'd1' }), s({ id: 'e1', column: 'needs' }),
  ]
  const t = theme({
    a1: { key: 'A', label: 'Alpha' },
    b1: { key: 'B', label: 'Beta' }, b2: { key: 'B', label: 'Beta' },
    c1: { key: 'C', label: 'Charlie', due: '2026-12-09' },
    d1: { key: 'D', label: 'Delta', due: '2026-12-08' },
    e1: { key: 'E', label: 'Echo' },
  })
  const g = groupSessions(sessions, 'theme', { project, theme: t }, NOW)
  // Delta (12-08), Charlie (12-09), then no deadline: Beta (2 needs), Echo (1 needs), Alpha (0)
  expect(g.map(x => x.key)).toEqual(['D', 'C', 'B', 'E', 'A'])
  expect(g[0].due).toBe('2026-12-08')
})

test('label breaks ties', () => {
  const t = theme({ a: { key: 'z', label: 'Zed' }, b: { key: 'y', label: 'Ace' } })
  const g = groupSessions([s({ id: 'a' }), s({ id: 'b' })], 'theme', { project, theme: t }, NOW)
  expect(g.map(x => x.label)).toEqual(['Ace', 'Zed'])
})

test('by project groups by cwd and sorts rows inside columns', () => {
  const t = theme({ a: { key: 't', label: 'T', due: '2026-12-20' }, b: { key: 't', label: 'T', due: '2026-12-08' } })
  const g = groupSessions(
    [s({ id: 'a', cwd: '/Users/me/code/x' }), s({ id: 'b', cwd: '/Users/me/code/x' })],
    'project', { project, theme: t }, NOW)
  expect(g).toHaveLength(1)
  expect(g[0].rows.working.map(r => r.id)).toEqual(['b', 'a'])
  expect(g[0].due).toBe('2026-12-08')
})
