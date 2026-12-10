import { expect, test } from 'claude-code/testing'
import { appSession } from './fixtures/app-session'
import { mergeAppSessions, parseAppSession, type AppSession } from '../hooks/core/app-sessions'
import { readAppSessions } from '../hooks/app-sessions-io'
import type { BoardSession } from '../hooks/core/types'

const NOW = 1_790_100_000_000
const DAY = 24 * 60 * 60 * 1000
const CLI = 'c5e20b94-6a13-4d7f-b8e0-93a2f1d46c57'

test('parses the scrubbed fixture', () => {
  expect(parseAppSession(appSession)).toEqual({
    localId: 'local_4b1e7c92-3a58-4d06-9f1b-62c8e05a7d13', cliSessionId: CLI, title: 'Beta refactor plan',
    cwd: '/Users/me/code/beta', lastActivityAt: 1_790_000_000_000, lastTurnEdgeAt: 1_789_999_000_000,
    isArchived: false, needsAction: true, ask: 'Pick a migration order',
    summary: 'Drafted a migration plan and listed the open questions.',
  })
})

test('the wrap-up line is trimmed, capped at 200 chars and dropped unless a non-empty string', () => {
  const wrap = (description: unknown) => parseAppSession({ ...appSession, turnWrapUp: { description } })?.summary
  expect(wrap('  Shipped the fix.  ')).toBe('Shipped the fix.')
  expect(wrap('x'.repeat(250))?.length).toBe(200)
  expect(wrap('   ')).toBeUndefined()
  expect(wrap(42)).toBeUndefined()
  expect(parseAppSession({ ...appSession, turnWrapUp: 'text' })?.summary).toBeUndefined()
  expect(parseAppSession({ ...appSession, turnWrapUp: undefined })?.summary).toBeUndefined()
  expect(parseAppSession({ ...appSession, turnWrapUp: undefined })).not.toHaveProperty('summary')
})

test('wrong shapes parse to null', () => {
  expect(parseAppSession([appSession])).toBeNull()
  expect(parseAppSession(null)).toBeNull()
  expect(parseAppSession({ ...appSession, cliSessionId: undefined })).toBeNull()
  expect(parseAppSession({ ...appSession, sessionId: 'abc' })).toBeNull()
  expect(parseAppSession({ ...appSession, title: 5 })).toBeNull()
})

test('needsAction comes from needs_action or an interrupted question; timestamps may be ISO strings', () => {
  const quiet = { ...appSession, postTurnSummary: { needs_action: '' }, interruptedAwaitingPerson: null }
  expect(parseAppSession(quiet)?.needsAction).toBe(false)
  expect(parseAppSession({ ...quiet, postTurnSummary: undefined })?.needsAction).toBe(false)
  expect(parseAppSession({ ...quiet, interruptedAwaitingPerson: { q: 1 } })?.needsAction).toBe(true)
  const iso = parseAppSession({ ...quiet, lastActivityAt: '2026-12-08T10:00:00Z', lastTurnEdgeAt: undefined })
  expect(iso?.lastActivityAt).toBe(Date.parse('2026-12-08T10:00:00Z'))
  expect(iso?.lastTurnEdgeAt).toBeUndefined()
})

test('ask is the current question: set only when the summary covers the latest reply and no turn is open', () => {
  const ask = (over: Record<string, unknown>) => parseAppSession({ ...appSession, ...over })?.ask
  const summary = appSession.postTurnSummary
  expect(ask({})).toBe('Pick a migration order')
  expect(ask({ lastAssistantUuid: 'newer-reply' })).toBeUndefined()
  expect(ask({ postTurnSummary: { ...summary, summarizes_uuid: undefined } })).toBeUndefined()
  expect(ask({ turnOpenAt: 1_790_000_000_500 })).toBeUndefined()
  expect(ask({ turnOpenAt: null })).toBe('Pick a migration order')
  expect(ask({ postTurnSummary: { ...summary, needs_action: '  ' } })).toBeUndefined()
  expect(ask({ postTurnSummary: { ...summary, needs_action: 'x'.repeat(250) } })?.length).toBe(200)
  expect(parseAppSession({ ...appSession, lastAssistantUuid: 'newer-reply' })).not.toHaveProperty('ask')
})

const board = (over: Partial<BoardSession> = {}): BoardSession =>
  ({ id: CLI, name: 'beta refactor', cwd: '/Users/me/code/beta', kind: 'interactive', surface: null,
     column: 'working', isUnknown: false, since: 5, ...over })
const app = (over: Partial<AppSession> = {}): AppSession =>
  ({ localId: 'local_x1', cliSessionId: CLI, title: 'Beta refactor plan', cwd: '/Users/me/code/beta',
     lastActivityAt: NOW - DAY, isArchived: false, needsAction: false, ...over })

test('a running session gains localId and title but keeps its live column', () => {
  const [s] = mergeAppSessions([board()], [app({ needsAction: true })], NOW)
  expect(s).toMatchObject({ localId: 'local_x1', name: 'Beta refactor plan', surface: 'desktop', column: 'working' })
})

test('an idle running session moves to Needs you when the app says its last reply asks something', () => {
  const [s] = mergeAppSessions([board({ column: 'done', isUnknown: true })], [app({ needsAction: true, ask: 'Fix the edge first?' })], NOW)
  expect(s).toMatchObject({ column: 'needs', isUnknown: false, waitingFor: 'input needed', waitingDetail: 'Fix the edge first?' })
})

test('the app ask never overrides a busy session or a live waiting reason', () => {
  const [busy] = mergeAppSessions([board({ column: 'working' })], [app({ ask: 'Q?' })], NOW)
  expect(busy).toMatchObject({ column: 'working' })
  expect(busy).not.toHaveProperty('waitingFor')
  const live = board({ column: 'needs', waitingFor: 'permission prompt', waitingDetail: 'Bash: npm test' })
  const [waiting] = mergeAppSessions([live], [app({ ask: 'Q?' })], NOW)
  expect(waiting).toMatchObject({ waitingFor: 'permission prompt', waitingDetail: 'Bash: npm test' })
})

test('an idle running session without a current ask stays Done', () => {
  const [s] = mergeAppSessions([board({ column: 'done' })], [app({ needsAction: true })], NOW)
  expect(s?.column).toBe('done')
})

test('a not-running session that asks shows its question', () => {
  const [s] = mergeAppSessions([], [app({ needsAction: true, ask: 'Lock the script?' })], NOW)
  expect(s).toMatchObject({ column: 'needs', waitingFor: 'input needed', waitingDetail: 'Lock the script?' })
})

test('a known surface is kept; an empty title keeps the live name', () => {
  const [s] = mergeAppSessions([board({ surface: 'terminal' })], [app({ title: '' })], NOW)
  expect(s).toMatchObject({ surface: 'terminal', name: 'beta refactor', localId: 'local_x1' })
})

test('not-running recent sessions are added as done or needs', () => {
  const out = mergeAppSessions([], [
    app({ cliSessionId: 'a', localId: 'local_a', lastTurnEdgeAt: NOW - 5 }),
    app({ cliSessionId: 'b', localId: 'local_b', needsAction: true }),
  ], NOW)
  expect(out.map(s => [s.id, s.column, s.since])).toEqual([['a', 'done', NOW - 5], ['b', 'needs', NOW - DAY]])
  expect(out[0]).toMatchObject({ kind: 'interactive', surface: 'desktop', isUnknown: false, localId: 'local_a', name: 'Beta refactor plan' })
})

test('the wrap-up line carries onto running and app-only rows', () => {
  const [running] = mergeAppSessions([board()], [app({ summary: 'Wrote the plan.' })], NOW)
  expect(running?.summary).toBe('Wrote the plan.')
  const [only] = mergeAppSessions([], [app({ summary: 'Finished the docs.' })], NOW)
  expect(only?.summary).toBe('Finished the docs.')
  const [none] = mergeAppSessions([board()], [app()], NOW)
  expect(none).not.toHaveProperty('summary')
})

test('archived or over-7-day-old sessions are omitted', () => {
  const out = mergeAppSessions([], [
    app({ cliSessionId: 'a', isArchived: true }),
    app({ cliSessionId: 'b', lastActivityAt: NOW - 8 * DAY }),
  ], NOW)
  expect(out).toEqual([])
})

/** A fake `$` over an in-memory tree: `files` maps absolute path to text, `Error` to make a read throw. */
function fakeFs(files: Record<string, string | Error>, home: string | undefined = '/Users/me') {
  const root = `${home}/Library/Application Support/Claude/claude-code-sessions`
  const kids = (dir: string) => {
    const pre = dir + '/'
    const names = new Map<string, 'dir' | 'file'>()
    for (const p of Object.keys(files)) if (p.startsWith(pre)) {
      const rest = p.slice(pre.length).split('/')
      names.set(rest[0], rest.length > 1 ? 'dir' : 'file')
    }
    return [...names].map(([name, kind]) => ({ name, kind }))
  }
  return {
    env: { get: async (_: string) => home },
    fs: {
      exists: async (p: string) => p === root || kids(p).length > 0,
      list: async (p: string) => {
        const k = kids(p)
        if (!k.length) throw new Error('ENOENT')
        return k
      },
      read: async (p: string) => {
        const f = files[p]
        if (f === undefined || f instanceof Error) throw f ?? new Error('ENOENT')
        return f
      },
    },
    root,
  }
}

test('readAppSessions walks account/org folders and skips one bad file', async () => {
  const $ = fakeFs({})
  const dir = `${$.root}/acct/org`
  const mk = fakeFs({
    [`${dir}/local_good.json`]: JSON.stringify(appSession),
    [`${dir}/local_bad.json`]: '{not json',
    [`${dir}/local_unreadable.json`]: new Error('EACCES'),
    [`${dir}/local_array.json`]: '[]',
    [`${dir}/notes.txt`]: 'x',
    [`${$.root}/acct2/org2/local_other.json`]: JSON.stringify({ ...appSession, sessionId: 'local_zz', cliSessionId: 'zz' }),
  })
  const out = await readAppSessions(mk)
  expect(out.isAvailable).toBe(true)
  expect(out.sessions.map(s => s.cliSessionId).sort()).toEqual([CLI, 'zz'].sort())
})

test('readAppSessions: no folder is ok and empty; a throwing fs or missing HOME is unavailable', async () => {
  expect(await readAppSessions({ ...fakeFs({}), fs: { exists: async () => false } })).toEqual({ sessions: [], isAvailable: true })
  const boom = { ...fakeFs({}), fs: { exists: async () => { throw new Error('EPERM') } } }
  expect(await readAppSessions(boom)).toEqual({ sessions: [], isAvailable: false })
  expect(await readAppSessions(fakeFs({}, undefined))).toEqual({ sessions: [], isAvailable: false })
})
