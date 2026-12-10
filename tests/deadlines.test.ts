import { expect, test } from 'claude-code/testing'
import { dueOfFor, sectionOfSession } from '../hooks/core/deadlines'
import type { ThemeState } from '../hooks/core/themes'
import type { BoardSession } from '../hooks/core/types'

const s = (id: string, cwd = '/Users/me/code/app'): BoardSession =>
  ({ id, name: id, cwd, kind: 'interactive', surface: 'desktop', column: 'needs', isUnknown: false, since: 100 })

const themes: ThemeState = {
  themes: {
    a: { theme: 'Work', source: 'auto' },
    m: { theme: 'Home', source: 'manual' },
    g: { theme: 'Side', source: 'group' },
    f: { theme: 'ignored', source: 'fallback' },
    f2: { theme: 'ignored', source: 'fallback' },
  },
  dues: {
    Work: { due: '2026-12-12', source: 'auto' },
    Home: { cleared: true, source: 'manual' },
    app: { due: '2026-12-20', source: 'manual' },
  },
}
const projects = { f: { key: '/Users/me/code/app', label: 'app' } }

test('a session’s section is its theme entry’s theme', () => {
  expect(sectionOfSession(s('a'), themes, projects)).toBe('Work')
  expect(sectionOfSession(s('m'), themes, projects)).toBe('Home')
  expect(sectionOfSession(s('g'), themes, projects)).toBe('Side')
})

test('a fallback section is the project label, else the folder name', () => {
  expect(sectionOfSession(s('f'), themes, projects)).toBe('app')
  expect(sectionOfSession(s('f2', '/Users/me/code/other'), themes, projects)).toBe('other')
})

test('a session with no theme entry has no section', () => {
  expect(sectionOfSession(s('none'), themes, projects)).toBe(undefined)
})

test('dueOfFor gives the section’s deadline, none when cleared or unsectioned', () => {
  const dueOf = dueOfFor(themes, projects)
  expect(dueOf(s('a'))).toBe('2026-12-12')
  expect(dueOf(s('f'))).toBe('2026-12-20')
  expect(dueOf(s('m'))).toBe(undefined)
  expect(dueOf(s('none'))).toBe(undefined)
})
