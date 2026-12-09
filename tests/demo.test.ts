import { expect, test } from 'claude-code/testing'
import { demoData } from '../hooks/core/demo'

const NOW = Date.UTC(2026, 11, 9, 4, 0)

test('demo data covers every tab, where sessions run, and the section features', () => {
  const d = demoData(NOW, '2026-12-09')
  const cols = d.snapshot.sessions.map(s => s.column)
  expect(cols.filter(c => c === 'needs').length).toBe(2)
  expect(cols.filter(c => c === 'working').length).toBe(3)
  expect(cols.filter(c => c === 'done').length).toBeGreaterThanOrEqual(3)
  const kinds = new Set(d.snapshot.sessions.map(s => s.kind === 'background' ? 'background' : s.surface))
  expect([...kinds].sort()).toEqual(['background', 'desktop', 'terminal'])
  // A permission prompt and a question in Needs you.
  expect(d.snapshot.sessions.some(s => s.waitingFor === 'permission prompt' && s.waitingDetail)).toBe(true)
  expect(d.snapshot.sessions.some(s => s.waitingFor === 'input needed' && s.waitingDetail)).toBe(true)
  // Every session has a project and a section.
  for (const s of d.snapshot.sessions) {
    expect(d.snapshot.projects[s.id]).toBeDefined()
    expect(d.themes.themes[s.id]?.theme).toBeDefined()
    expect(s.since).toBeLessThanOrEqual(NOW)
  }
  // App sections, one session moved off its app section (so the picker offers Follow app section).
  expect(d.appGroups.length).toBeGreaterThan(0)
  const moved = Object.entries(d.sectionOf).filter(([id, app]) => d.themes.themes[id]?.theme !== app)
  expect(moved.length).toBe(1)
  expect(d.themes.themes[moved[0]![0]]?.source).toBe('manual')
  // One deadline due soon (red), one later.
  const dues = Object.values(d.themes.dues).map(x => ('due' in x ? x.due : '')).sort()
  expect(dues).toEqual(['2026-12-11', '2026-12-18'])
})

test('demo data is made up: no real home folder, ids marked as demo', () => {
  const d = demoData(NOW, '2026-12-09')
  for (const s of d.snapshot.sessions) {
    expect(s.id.startsWith('demo-')).toBe(true)
    expect(s.cwd === '/Users/demo' || s.cwd.startsWith('/Users/demo/')).toBe(true)
  }
})
