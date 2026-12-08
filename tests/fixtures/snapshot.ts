import type { BoardSession, Snapshot } from '../../hooks/core/types'

/** Invented sessions: 2 need you, 2 working, 5 done (one of them unknown). */
export const NOW = 1_790_000_000_000
const min = 60_000

const row = (id: string, column: BoardSession['column'], extra: Partial<BoardSession> = {}): BoardSession => ({
  id, name: id, cwd: '/Users/me/code/alpha', kind: 'interactive', surface: 'desktop',
  column, isUnknown: false, since: NOW - 5 * min, ...extra,
})

export const sessions: BoardSession[] = [
  row('push-fix', 'needs', { name: 'Fix the push hook', waitingFor: 'permission prompt',
    waitingDetail: 'Bash: git push', since: NOW - 12 * min, cwd: '/Users/me/code/beta' }),
  row('db-pick', 'needs', { name: 'Pick a database', waitingFor: 'input needed',
    waitingDetail: 'Which database should I use?', since: NOW - 3 * min }),
  row('docs', 'working', { name: 'Write the docs', since: NOW - 4 * min, firstPrompt: 'Write the setup guide for new users' }),
  row('tests', 'working', { name: 'Run the tests', cwd: '/Users/me/code/beta' }),
  row('done-1', 'done', { name: 'Old refactor', since: NOW - 120 * min }),
  row('done-2', 'done', { name: 'Lint pass', summary: 'Fixed 12 lint warnings in the parser.' }),
  row('done-3', 'done', { name: 'Bump deps', cwd: '/Users/me/code/gamma' }),
  row('done-4', 'done', { name: 'Rename files', cwd: '/Users/me/code/gamma' }),
  row('mystery', 'done', { name: 'Mystery session', isUnknown: true, cwd: '/Users/me/code/gamma' }),
]

export const projects: Snapshot['projects'] = Object.fromEntries(sessions.map(s => {
  const label = s.cwd.split('/').pop()!
  return [s.id, { key: s.cwd, label }]
}))

export const snapshot: Snapshot = { at: NOW, sessions, projects, appSource: 'ok' }
