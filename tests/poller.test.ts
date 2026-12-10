import { expect, mock, test } from 'claude-code/testing'
import { agents } from './fixtures/agents'
import { LEASE_CODE, needsTransitions, parseAgents } from '../hooks/core/poller'
import { pollOnce, tryLead } from '../hooks/poller'
import { appSession } from './fixtures/app-session'
import type { BoardSession, Snapshot } from '../hooks/core/types'

const mem = new Map<string, { value: unknown; version: number }>()
let ver = 0
let runs: { stdout: string; exitCode: number } | 'throw' = { stdout: JSON.stringify(agents), exitCode: 0 }
const toasts: string[] = []
/** What the leader wrote and renamed, by path; `failWrites` makes every status write reject. */
const files = new Map<string, string>()
const renames: [string, string][] = []
let failWrites = false
const prompts: string[] = []

/** In-memory versioned store, process and toast hooks beneath the plugin. */
function boot(on: any, now = 1000, sessionId = 'me') {
  const clock = mock.clock(on, { now })
  mem.clear(); toasts.length = 0
  runs = { stdout: JSON.stringify(agents), exitCode: 0 }
  on('store.get', (_$: any, e: any) => {
    const h = mem.get(e.key)
    return e.isVersioned ? { value: h?.value, version: h?.version ?? 0 } : { value: h?.value }
  })
  on('store.set', (_$: any, e: any) => {
    const h = mem.get(e.key)
    if (e.ifVersion !== undefined && (h?.version ?? 0) !== e.ifVersion) {
      return { value: { isSet: false, version: h?.version ?? 0 } }
    }
    const version = ++ver
    mem.set(e.key, { value: JSON.parse(JSON.stringify(e.value)), version })
    return { value: e.ifVersion !== undefined ? { isSet: true, version } : undefined }
  })
  on('store.delete', (_$: any, e: any) => { mem.delete(e.key); return { value: undefined } })
  on('store.keys', () => ({ value: [...mem.keys()] }))
  on('session.id', () => ({ value: sessionId }))
  on('session.start', (_$: any, e: any) => ({ cwd: e.cwd }))
  on('ui.toast', (_$: any, e: any) => { toasts.push(e.text); return { value: undefined } })
  files.clear(); renames.length = 0; failWrites = false
  // Status writes never reach the disk, whatever HOME is.
  on('fs.write', (_$: any, e: any, next: any) => {
    if (!e.path.includes('/.claude/agent-inbox/')) return next(e)
    if (failWrites) throw new Error('EACCES')
    files.set(e.path, e.text)
    return { value: undefined }
  })
  on('fs.rename', (_$: any, e: any, next: any) => {
    if (!e.from.includes('/.claude/agent-inbox/')) return next(e)
    const text = files.get(e.from)
    if (text === undefined) throw new Error('ENOENT')
    files.delete(e.from); files.set(e.to, text); renames.push([e.from, e.to])
    return { value: undefined }
  })
  prompts.length = 0
  on('model.complete', (_$: any, e: any) => {
    prompts.push(e.prompt)
    return { value: { isAnswered: true, text: '{"theme": "Work", "due": null}', usage: {} } }
  })
  // No user rules file on the test machine's behalf.
  on('fs.exists', (_$: any, e: any, next: any) => (e.path.includes('/.claude/skills/') || e.path.startsWith('/Users/me/') ? { value: false } : next(e)))
  on('process.run', (_$: any, e: any) => {
    if (e.argv[0] === 'git') return { value: { exitCode: 128, stdout: '', stderr: 'not a repo' } }
    if (runs === 'throw') throw new Error('ENOENT')
    return { value: { exitCode: runs.exitCode, stdout: runs.stdout, stderr: '' } }
  })
  return clock
}

/** A bare `$` over the same in-memory store, to call the poller's functions directly. */
function fakeDollar(now = 1000) {
  return {
    store: {
      get: async (k: string, o?: any) => o?.isVersioned
        ? { value: mem.get(k)?.value, version: mem.get(k)?.version ?? 0 } : mem.get(k)?.value,
      set: async (k: string, v: unknown, o?: any) => {
        const h = mem.get(k)
        if (o && (h?.version ?? 0) !== o.ifVersion) return { isSet: false, version: h?.version ?? 0 }
        mem.set(k, { value: JSON.parse(JSON.stringify(v)), version: ++ver })
        return o ? { isSet: true, version: ver } : undefined
      },
      delete: async (k: string) => { mem.delete(k) },
      keys: async () => [...mem.keys()],
    },
    process: { run: async (argv: string[]) => {
      if (argv[0] === 'git') return { exitCode: 128, stdout: '', stderr: '' }
      if (runs === 'throw') throw new Error('ENOENT')
      return { exitCode: runs.exitCode, stdout: runs.stdout, stderr: '' }
    } },
    clock: { now: async () => now },
    env: { get: async (_: string) => '/Users/me' },
    fs: appFs,
  }
}

const APP_DIR = '/Users/me/Library/Application Support/Claude/claude-code-sessions'
/** No desktop app by default; tests replace members to supply records or fail. */
const appFs: any = { exists: async () => false }

const get = (k: string) => mem.get(k)?.value

test('only one of two sessions leads; the other takes over after the lease lapses', async (_$, on) => {
  boot(on)
  const $ = fakeDollar()
  expect(await tryLead($, 'a', 1000)).toBe(true)
  expect(await tryLead($, 'b', 1000)).toBe(false)
  expect(await tryLead($, 'a', 5000)).toBe(true) // renew
  expect(get('lease')).toEqual({ owner: 'a', until: 30_000, code: LEASE_CODE })
  expect(await tryLead($, 'b', 29_999)).toBe(false)
  expect(await tryLead($, 'b', 30_001)).toBe(true)
  expect(await tryLead($, 'a', 30_002)).toBe(false)
  expect(get('lease')).toEqual({ owner: 'b', until: 55_001, code: LEASE_CODE })
})

test('pollOnce publishes merged sessions from the fixture', async (_$, on) => {
  boot(on)
  const $ = fakeDollar()
  mem.set('rec:c5e20b94-6a13-4d7f-b8e0-93a2f1d46c57', { version: 1, value: {
    sessionId: 'c5e20b94-6a13-4d7f-b8e0-93a2f1d46c57', status: 'waiting', waitingFor: 'permission prompt',
    surface: 'terminal', stateSince: 3500, updatedAt: 3500 } })
  const snap = await pollOnce($, 9000)
  expect(snap.at).toBe(9000)
  expect(snap.error).toBeUndefined()
  const col = (id: string) => snap.sessions.find(s => s.id === id)?.column
  expect(snap.sessions.length).toBe(5)
  expect(col('c5e20b94-6a13-4d7f-b8e0-93a2f1d46c57')).toBe('needs')
  expect(col('0b8f3d6a-e4c7-41a9-a5d2-7f61c90e8b34')).toBe('needs')
  expect(col('3f6c1a52-7d0e-4b8a-9c21-5e4a8f10b6d3')).toBe('done')
  expect(snap.projects['3f6c1a52-7d0e-4b8a-9c21-5e4a8f10b6d3']).toEqual({ key: '/Users/me/code/alpha', label: 'alpha' })
  expect(get('snapshot')).toEqual(snap)
})

test('background entries without pid or status are accepted; malformed ones skipped', () => {
  const out = parseAgents(JSON.stringify([
    { id: 'x', cwd: '/c', kind: 'background', startedAt: 5, sessionId: 'abc-1', name: 'bg', state: 'blocked' },
    { cwd: '/c', kind: 'background', startedAt: 5 },
    'junk', null,
  ]))
  expect(out).toEqual([{ cwd: '/c', kind: 'background', startedAt: 5, sessionId: 'abc-1', name: 'bg', state: 'blocked' }])
})

test('failed refresh keeps the previous sessions and says so', async (_$, on) => {
  boot(on)
  const $ = fakeDollar()
  const first = await pollOnce($, 1000)
  expect(first.sessions.length).toBe(5)
  for (const bad of [{ stdout: '', exitCode: 1 }, { stdout: 'not json', exitCode: 0 }, 'throw'] as const) {
    runs = bad
    const snap = await pollOnce($, 2000)
    expect(snap.sessions).toEqual(first.sessions)
    expect(snap.error).toBe("Couldn't refresh sessions. Retrying.")
    expect((get('snapshot') as Snapshot).error).toBe("Couldn't refresh sessions. Retrying.")
  }
  runs = { stdout: JSON.stringify(agents), exitCode: 0 }
  expect((await pollOnce($, 3000)).error).toBeUndefined()
})

const s = (id: string, column: BoardSession['column']): BoardSession =>
  ({ id, name: id, cwd: '/x', kind: 'interactive', surface: null, column, isUnknown: false, since: 1 })
const snap = (...sessions: BoardSession[]): Snapshot => ({ at: 1, sessions, projects: {} })

test('needsTransitions reports idle→needs once, not needs→needs', () => {
  const a = snap(s('1', 'done'), s('2', 'needs'))
  const b = snap(s('1', 'needs'), s('2', 'needs'))
  expect(needsTransitions(a, b).map(x => x.id)).toEqual(['1'])
  expect(needsTransitions(b, b)).toEqual([])
})

async function waitingSession(on: any) {
  mem.set('rec:c5e20b94-6a13-4d7f-b8e0-93a2f1d46c57', { version: 1, value: {
    sessionId: 'c5e20b94-6a13-4d7f-b8e0-93a2f1d46c57', status: 'waiting', waitingFor: 'input needed',
    waitingDetail: 'Which one?', surface: 'terminal', stateSince: 3500, updatedAt: 3500 } })
}

test('the leader toasts a new needs-you session exactly once', async ($, on) => {
  const clock = boot(on, 10_000)
  await $.session.start({ cwd: '/Users/me/code/x', surface: 'terminal', isInteractive: true })
  await clock.advance(15_000)
  expect(get('snapshot')).toBeDefined()
  expect(toasts).toEqual([]) // first snapshot is a baseline, not news
  await waitingSession(on)
  await clock.advance(15_000)
  expect(toasts).toEqual(['beta refactor needs you: "Which one?"'])
  await clock.advance(60_000)
  expect(toasts.length).toBe(1)
})

test('a session on newer code takes the lease from a leader on older code, but not the other way', async (_$, on) => {
  boot(on)
  const $ = fakeDollar()
  mem.set('lease', { version: 1, value: { owner: 'old', until: 1_000_000 } }) // written by code before LEASE_CODE existed
  expect(await tryLead($, 'new', 1000)).toBe(true)
  expect(get('lease')).toEqual({ owner: 'new', until: 26_000, code: LEASE_CODE })
  mem.set('lease', { version: 9, value: { owner: 'future', until: 1_000_000, code: LEASE_CODE + 1 } })
  expect(await tryLead($, 'new', 2000)).toBe(false)
})

test('a leader on code 5 gives way: its prefs reader drops sortBy on every prune', async (_$, on) => {
  boot(on)
  const $ = fakeDollar()
  mem.set('lease', { version: 1, value: { owner: 'old', until: 1_000_000, code: 5 } })
  expect(await tryLead($, 'new', 1000)).toBe(true)
})

test('a session that does not hold the lease neither polls nor toasts', async ($, on) => {
  const clock = boot(on, 10_000)
  mem.set('lease', { version: 1, value: { owner: 'someone-else', until: 1_000_000, code: LEASE_CODE } })
  await $.session.start({ cwd: '/Users/me/code/x', surface: 'terminal', isInteractive: true })
  await waitingSession(on)
  await clock.advance(60_000)
  expect(toasts).toEqual([])
  expect(get('snapshot')).toBeUndefined()
})

test('pollOnce merges desktop records: running gets localId and title, others are added', async (_$, on) => {
  boot(on)
  const $: any = fakeDollar()
  const files: Record<string, string> = {
    'a/o/local_1.json': JSON.stringify({ ...appSession, sessionId: 'local_run', cliSessionId: 'c5e20b94-6a13-4d7f-b8e0-93a2f1d46c57', lastActivityAt: 8000 }),
    'a/o/local_2.json': JSON.stringify({ ...appSession, sessionId: 'local_old', cliSessionId: 'dddd', title: 'Closed one', lastActivityAt: 8000, postTurnSummary: { needs_action: '' } }),
  }
  appFs.exists = async () => true
  appFs.list = async (p: string) => p === APP_DIR ? [{ name: 'a', kind: 'dir' }] : p.endsWith('/a') ? [{ name: 'o', kind: 'dir' }]
    : Object.keys(files).map(f => ({ name: f.split('/')[2], kind: 'file' }))
  appFs.read = async (p: string) => files[p.slice(APP_DIR.length + 1)]
  const snap = await pollOnce($, 9000)
  expect(snap.appSource).toBe('ok')
  const run = snap.sessions.find(s => s.id === 'c5e20b94-6a13-4d7f-b8e0-93a2f1d46c57')
  expect(run).toMatchObject({ localId: 'local_run', name: 'Beta refactor plan', column: 'working' })
  expect(snap.sessions.find(s => s.id === 'dddd')).toMatchObject({ column: 'done', localId: 'local_old', name: 'Closed one' })
  expect(snap.sessions.length).toBe(6)
})

test('pollOnce with a failing app source still publishes the running sessions, marked unavailable', async (_$, on) => {
  boot(on)
  const $: any = fakeDollar()
  appFs.exists = async () => { throw new Error('EPERM') }
  const snap = await pollOnce($, 9000)
  expect(snap.appSource).toBe('unavailable')
  expect(snap.error).toBeUndefined()
  expect(snap.sessions.length).toBe(5)
  appFs.exists = async () => false
})

test('a failed claude agents call keeps its previous sessions even when the app source works', async (_$, on) => {
  boot(on)
  const $: any = fakeDollar()
  const first = await pollOnce($, 1000)
  runs = { stdout: '', exitCode: 1 }
  const snap = await pollOnce($, 2000)
  expect(snap.sessions).toEqual(first.sessions)
  expect(snap.error).toBe("Couldn't refresh sessions. Retrying.")
})

test('the leader does not toast a snoozed session entering Needs you', async ($, on) => {
  const clock = boot(on, 10_000)
  mem.set('prefs', { version: 1, value: { snoozed: {
    'c5e20b94-6a13-4d7f-b8e0-93a2f1d46c57': { until: 10_000_000, column: 'needs' } } } })
  await $.session.start({ cwd: '/Users/me/code/x', surface: 'terminal', isInteractive: true })
  await clock.advance(15_000)
  await waitingSession(on)
  await clock.advance(15_000)
  expect(toasts).toEqual([])
})

test('the leader prunes snoozes that ended and sessions that are gone', async ($, on) => {
  const clock = boot(on, 10_000)
  mem.set('prefs', { version: 1, value: { notify: true, grouping: 'project', snoozed: {
    '3f6c1a52-7d0e-4b8a-9c21-5e4a8f10b6d3': { until: 'change', column: 'needs' },
    gone: { until: 10_000_000, column: 'needs' } }, clearedDone: { gone: 5 } } })
  await $.session.start({ cwd: '/Users/me/code/x', surface: 'terminal', isInteractive: true })
  await clock.advance(15_000)
  expect(get('prefs')).toEqual({ notify: true, autoOpen: true, grouping: 'project', sortBy: 'deadline', snoozed: {}, clearedDone: {}, markedDone: {}, reviewFrom: 10_000 })
})

test('the leader sorts unthemed sessions into themes after a good poll', async ($, on) => {
  const clock = boot(on, 10_000)
  await $.session.start({ cwd: '/Users/me/code/x', surface: 'terminal', isInteractive: true })
  await clock.advance(15_000)
  await clock.advance(3_000)
  expect(prompts.length).toBe(5)
  const themed = [...mem.keys()].filter(k => k.startsWith('theme:'))
  expect(themed.length).toBe(5)
  expect(get(themed[0]!)).toEqual({ theme: 'Work', source: 'auto' })
  await clock.advance(60_000)
  expect(prompts.length).toBe(5)
})

test('a session that does not lead classifies nothing', async ($, on) => {
  const clock = boot(on, 10_000)
  mem.set('lease', { version: 1, value: { owner: 'someone-else', until: 1_000_000, code: LEASE_CODE } })
  await $.session.start({ cwd: '/Users/me/code/x', surface: 'terminal', isInteractive: true })
  await clock.advance(60_000)
  expect(prompts).toEqual([])
})

test('the leader drops sections of sessions gone from the list, but not hand-picked ones', async ($, on) => {
  const clock = boot(on, 10_000)
  // Readable app history: HOME set and no desktop app folder.
  on('env.get', (_$: any, e: any, next: any) => (e.name === 'HOME' ? { value: '/Users/me' } : next(e)))
  mem.set('theme:gone-auto', { version: 1, value: { theme: 'Old', source: 'auto' } })
  mem.set('theme:gone-manual', { version: 1, value: { theme: 'Mine', source: 'manual' } })
  mem.set('theme:3f6c1a52-7d0e-4b8a-9c21-5e4a8f10b6d3', { version: 1, value: { theme: 'Live', source: 'auto' } })
  await $.session.start({ cwd: '/Users/me/code/x', surface: 'terminal', isInteractive: true })
  await clock.advance(15_000)
  expect(get('theme:gone-auto')).toBeUndefined()
  expect(get('theme:gone-manual')).toEqual({ theme: 'Mine', source: 'manual' })
  expect(get('theme:3f6c1a52-7d0e-4b8a-9c21-5e4a8f10b6d3')).toEqual({ theme: 'Live', source: 'auto' })
})

test('sections are kept while the app history cannot be read', async ($, on) => {
  const clock = boot(on, 10_000)
  const old = appFs.exists
  appFs.exists = async () => { throw new Error('EACCES') }
  mem.set('theme:gone-auto', { version: 1, value: { theme: 'Old', source: 'auto' } })
  await $.session.start({ cwd: '/Users/me/code/x', surface: 'terminal', isInteractive: true })
  await clock.advance(15_000)
  appFs.exists = old
  expect(get('theme:gone-auto')).toEqual({ theme: 'Old', source: 'auto' })
})

const STATUS = '/Users/me/.claude/agent-inbox/status.json'
const homeIsMe = (on: any) => on('env.get', (_$: any, e: any, next: any) => (e.name === 'HOME' ? { value: '/Users/me' } : next(e)))
const status = () => JSON.parse(files.get(STATUS) ?? 'null')

test('the leader writes the status file in one step when it starts polling', async ($, on) => {
  const clock = boot(on, 10_000)
  homeIsMe(on)
  await $.session.start({ cwd: '/Users/me/code/x', surface: 'terminal', isInteractive: true })
  await clock.advance(0)
  expect(status()).toMatchObject({ version: 1, at: 10_000 })
  expect(renames).toEqual([[`${STATUS}.tmp`, STATUS]])
  expect([...files.keys()]).toEqual([STATUS])
})

test('the leader rewrites the status file on change, else on the 20 s heartbeat', async ($, on) => {
  const clock = boot(on, 10_000)
  homeIsMe(on)
  await $.session.start({ cwd: '/Users/me/code/x', surface: 'terminal', isInteractive: true })
  await clock.advance(15_000) // polls at 10 s (written) and 25 s (same, 15 s < 20 s)
  expect(status().at).toBe(10_000)
  expect(renames.length).toBe(1)
  await clock.advance(15_000) // 40 s: 30 s since the write, heartbeat
  expect(status().at).toBe(40_000)
  expect(renames.length).toBe(2)
  await waitingSession(on)
  await clock.advance(15_000) // 55 s: changed, written though only 15 s passed
  expect(renames.length).toBe(3)
  expect(status().needs.map((n: any) => n.detail)).toContain('"Which one?"')
})

test('a failing status write never stops polling', async ($, on) => {
  const clock = boot(on, 10_000)
  homeIsMe(on)
  failWrites = true
  await $.session.start({ cwd: '/Users/me/code/x', surface: 'terminal', isInteractive: true })
  await clock.advance(15_000)
  const at = (get('snapshot') as Snapshot).at
  await waitingSession(on)
  await clock.advance(15_000)
  expect((get('snapshot') as Snapshot).at).toBeGreaterThan(at)
  expect(toasts).toEqual(['beta refactor needs you: "Which one?"'])
  expect(files.size).toBe(0)
})

test('a session that does not lead writes no status file', async ($, on) => {
  const clock = boot(on, 10_000)
  homeIsMe(on)
  mem.set('lease', { version: 1, value: { owner: 'someone-else', until: 1_000_000, code: LEASE_CODE } })
  await $.session.start({ cwd: '/Users/me/code/x', surface: 'terminal', isInteractive: true })
  await clock.advance(60_000)
  expect(files.size).toBe(0)
})
