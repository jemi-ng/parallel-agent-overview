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

const theme = (m: Record<string, { key: string; label: string; due?: string }>) => (x: BoardSession) => m[x.id]!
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

// Sort by: Deadline or Waiting time.

const DUES = due({ late: '2026-12-20', soon: '2026-12-08', 'soon-older': '2026-12-08' })
const MIXED = () => [
  s({ id: 'none-new', since: 300 }),
  s({ id: 'late', since: 100 }),
  s({ id: 'none-old', since: 200 }),
  s({ id: 'soon', since: 500 }),
  s({ id: 'soon-older', since: 400 }),
]

test('waiting: needs and working rows oldest since first, ignoring deadlines', () => {
  expect(sortRows(MIXED(), DUES, NOW, 'waiting').map(r => r.id))
    .toEqual(['late', 'none-old', 'none-new', 'soon-older', 'soon'])
  const needs = MIXED().map(r => ({ ...r, column: 'needs' as const }))
  expect(sortRows(needs, DUES, NOW, 'waiting').map(r => r.id))
    .toEqual(['late', 'none-old', 'none-new', 'soon-older', 'soon'])
})

test('done rows are newest first in both modes', () => {
  const rows = [s({ id: 'd1', column: 'done', since: 100 }), s({ id: 'd2', column: 'done', since: 300 }),
    s({ id: 'n1', column: 'needs', since: 200 })]
  for (const by of ['deadline', 'waiting'] as const) {
    const done = sortRows(rows, () => undefined, NOW, by).filter(r => r.column === 'done').map(r => r.id)
    expect(done).toEqual(['d2', 'd1'])
  }
})

test('deadline: done ties break newest first', () => {
  const rows = [s({ id: 'old', column: 'done', since: 100 }), s({ id: 'new', column: 'done', since: 200 })]
  expect(sortRows(rows, () => '2026-12-10', NOW, 'deadline').map(r => r.id)).toEqual(['new', 'old'])
})

test('ties on since fall back to deadline', () => {
  const rows = [s({ id: 'late', column: 'needs', since: 100 }), s({ id: 'soon', column: 'needs', since: 100 })]
  expect(sortRows(rows, DUES, NOW, 'waiting').map(r => r.id)).toEqual(['soon', 'late'])
})

const WAIT_GROUPS = (workingSince: number) => ({
  sessions: [
    s({ id: 'a', column: 'needs', since: 500 }),
    s({ id: 'b', column: 'needs', since: 100 }),
    s({ id: 'c', column: 'working', since: workingSince }),
  ],
  t: theme({
    a: { key: 'A', label: 'Alpha', due: '2026-12-08' },
    b: { key: 'B', label: 'Beta' },
    c: { key: 'C', label: 'Charlie', due: '2026-12-09' },
  }),
})

test('waiting: the group with the longest Needs-you wait comes first', () => {
  const { sessions, t } = WAIT_GROUPS(50)
  expect(groupSessions(sessions, 'theme', { project, theme: t }, NOW, 'waiting').map(x => x.key))
    .toEqual(['B', 'A', 'C'])
  expect(groupSessions(sessions, 'theme', { project, theme: t }, NOW, 'deadline').map(x => x.key))
    .toEqual(['A', 'C', 'B'])
})

test('waiting: group order is the same for every column', () => {
  for (const workingSince of [1, 900]) {
    const { sessions, t } = WAIT_GROUPS(workingSince)
    expect(groupSessions(sessions, 'theme', { project, theme: t }, NOW, 'waiting').map(x => x.key))
      .toEqual(['B', 'A', 'C'])
  }
})

test('mixed columns: done stays newest first whatever the input order', () => {
  // A needs row whose since falls between the two done rows used to make the order a cycle.
  const d1 = s({ id: 'd1', column: 'done', since: 100 })
  const n = s({ id: 'n', column: 'needs', since: 200 })
  const d2 = s({ id: 'd2', column: 'done', since: 300 })
  for (const by of ['deadline', 'waiting'] as const) {
    for (const rows of [[d1, n, d2], [d2, n, d1], [n, d1, d2]]) {
      expect(sortRows(rows, () => undefined, NOW, by).map(r => r.id)).toEqual(['n', 'd2', 'd1'])
    }
  }
})

test('waiting: a Working-only pool (the Working tab) puts the longest-running section first', () => {
  const sessions = [
    s({ id: 'p', column: 'working', since: 800 }),
    s({ id: 'd', column: 'working', since: 100 }),
    s({ id: 'y', column: 'working', since: 500 }),
  ]
  const t = theme({
    p: { key: 'P', label: 'Photo app', due: '2026-12-18' },
    d: { key: 'D', label: 'Data pipeline' },
    y: { key: 'Y', label: 'YouTube' },
  })
  expect(groupSessions(sessions, 'theme', { project, theme: t }, NOW, 'waiting').map(x => x.key)).toEqual(['D', 'Y', 'P'])
})

test('waiting: a Done-only pool (the Done tab) puts the most recently finished section first', () => {
  const sessions = [s({ id: 'a', column: 'done', since: 100 }), s({ id: 'b', column: 'done', since: 900 })]
  const t = theme({ a: { key: 'A', label: 'Alpha', due: '2026-12-08' }, b: { key: 'B', label: 'Beta' } })
  expect(groupSessions(sessions, 'theme', { project, theme: t }, NOW, 'waiting').map(x => x.key)).toEqual(['B', 'A'])
})

test('waiting: sections with something waiting stay above those only working', () => {
  const sessions = [s({ id: 'w', column: 'working', since: 1 }), s({ id: 'n', column: 'needs', since: 900 })]
  const t = theme({ w: { key: 'W', label: 'Work' }, n: { key: 'N', label: 'Needs' } })
  expect(groupSessions(sessions, 'theme', { project, theme: t }, NOW, 'waiting').map(x => x.key)).toEqual(['N', 'W'])
})
