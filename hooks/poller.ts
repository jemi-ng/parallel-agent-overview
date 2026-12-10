import type { On } from 'claude-code'
import { LEASE_CODE, LEASE_MS, REFRESH_ERROR, canLead, needsTransitions, parseAgents, type Lease } from './core/poller'
import { mergeSessions } from './core/status'
import { mergeAppSessions } from './core/app-sessions'
import { readAppGroups, readAppSessions } from './app-sessions-io'
import { projectFor } from './core/group'
import { waitingText } from './core/format'
import type { Snapshot } from './core/types'
import { isSnoozed } from './core/prefs'
import { classifyPending } from './themes'
import { localDay } from './core/themes'
import { writeStatus, type StatusWrite } from './status-file'
import { LEASE_KEY, PANES_PREFIX, SNAPSHOT_KEY, THEME_PREFIX, readPrefs, readRecords, readSnapshot, readThemeState, recKey, updatePrefs } from './store'

/** Kept in one place: PATH inside the desktop app may differ from a terminal's. */
const CLAUDE_BIN = 'claude'
const AGENTS_ARGV = [CLAUDE_BIN, 'agents', '--json', '--all'] as const

const RENEW_MS = 10_000
const TICK_MS = 3_000
const FAST_MS = 3_000
const SLOW_MS = 15_000
const PANE_FRESH_MS = 10_000
const PRUNE_AFTER_MS = 24 * 60 * 60 * 1000

/** Repo roots by cwd; a cwd's repo rarely changes, so ask git once. */
const repoRoots = new Map<string, string | null>()

async function repoRootFor($: any, cwd: string): Promise<string | null> {
  if (repoRoots.has(cwd)) return repoRoots.get(cwd)!
  try {
    const r = await $.process.run(['git', '-C', cwd, 'rev-parse', '--show-toplevel'], { timeoutMs: 5000 })
    const root = r.exitCode === 0 && r.stdout.trim() ? r.stdout.trim() : null
    repoRoots.set(cwd, root)
    return root
  } catch {
    return null
  }
}

/** Take or renew the lease with a versioned write. True when `me` leads afterwards. */
export async function tryLead($: any, me: string, now: number): Promise<boolean> {
  const held = (await $.store.get(LEASE_KEY, { isVersioned: true })) as { value: Lease | undefined; version: number }
  if (!canLead(held.value, me, now)) return false
  const lease: Lease = { owner: me, until: now + LEASE_MS, code: LEASE_CODE }
  const res = await $.store.set(LEASE_KEY, lease, { ifVersion: held.version })
  return !!res?.isSet
}

/** List sessions, merge the reporter records and publish the snapshot. On failure keep the last sessions. */
export async function pollOnce($: any, now: number): Promise<Snapshot> {
  const prev = await readSnapshot($)
  let snapshot: Snapshot
  try {
    const run = await $.process.run([...AGENTS_ARGV], { timeoutMs: 10_000 })
    if (run.exitCode !== 0) throw new Error(`exit ${run.exitCode}`)
    const list = parseAgents(run.stdout)
    const live = mergeSessions(list, await readRecords($), now)
    const app = await readAppSessions($)
    const sessions = mergeAppSessions(live, app.sessions, now)
    const projects: Snapshot['projects'] = {}
    for (const s of sessions) projects[s.id] = projectFor(s.cwd, await repoRootFor($, s.cwd))
    snapshot = { at: now, sessions, projects, appSource: app.isAvailable ? 'ok' : 'unavailable' }
  } catch {
    snapshot = { at: now, sessions: prev?.sessions ?? [], projects: prev?.projects ?? {}, error: REFRESH_ERROR,
      ...(prev?.appSource ? { appSource: prev.appSource } : {}) }
  }
  await $.store.set(SNAPSHOT_KEY, snapshot)
  return snapshot
}

/**
 * Drop records of sessions gone from the list whose last update is over 24 h old, and the sections of
 * sessions gone from it, so ended ones leave the picker. Hand-picked sections stay, and nothing goes
 * while the app history can't be read, as its sessions are missing then rather than gone.
 */
async function prune($: any, snapshot: Snapshot, now: number): Promise<void> {
  const live = new Set(snapshot.sessions.map(s => s.id))
  for (const [id, rec] of Object.entries(await readRecords($))) {
    if (!live.has(id) && now - rec.updatedAt > PRUNE_AFTER_MS) await $.store.delete(recKey(id))
  }
  if (snapshot.appSource === 'unavailable') return
  for (const [id, entry] of Object.entries((await readThemeState($)).themes)) {
    if (!live.has(id) && entry.source !== 'manual') await $.store.delete(THEME_PREFIX + id)
  }
}

async function panesOpen($: any, now: number): Promise<boolean> {
  for (const key of (await $.store.keys()) as string[]) {
    if (!key.startsWith(PANES_PREFIX)) continue
    const beat = await $.store.get(key)
    if (typeof beat === 'number' && now - beat < PANE_FRESH_MS) return true
  }
  return false
}

async function notify($: any, prev: Snapshot | null, next: Snapshot, now: number): Promise<void> {
  if (!prev) return // first ever snapshot: nothing is "new" yet
  const prefs = await readPrefs($)
  if (!prefs.notify) return
  for (const s of needsTransitions(prev, next)) {
    if (isSnoozed(s, prefs, now)) continue
    const text = waitingText(s)
    $.ui.toast(text ? `${s.name} needs you: ${text}` : `${s.name} needs you`)
  }
}

type Loop = { leading: boolean; lastPoll: number; busy: boolean; isClassifying: boolean; status: StatusWrite }

/** Sort new sessions into themes beside the poll loop, one run at a time, so slow model calls never hold up polling. */
async function classify($: any, st: Loop, snapshot: Snapshot, now: number): Promise<void> {
  if (st.isClassifying) return
  st.isClassifying = true
  try {
    await classifyPending($, snapshot, localDay(now), await readAppGroups($))
  } catch { /* the next poll tries again */ } finally { st.isClassifying = false }
}

async function renew($: any, st: Loop): Promise<void> {
  try {
    st.leading = await tryLead($, String(await $.session.id()), Number(await $.clock.now()))
  } catch { st.leading = false }
}

async function tick($: any, st: Loop): Promise<void> {
  if (st.busy || !st.leading) return
  st.busy = true
  try {
    const now = Number(await $.clock.now())
    const interval = (await panesOpen($, now)) ? FAST_MS : SLOW_MS
    if (now - st.lastPoll < interval) return
    st.lastPoll = now
    const prev = await readSnapshot($)
    const next = await pollOnce($, now)
    // On a failed poll the snapshot keeps the last sessions, so the file still says what they were.
    try { await writeStatus($, next, now, st.status) } catch { /* the next poll writes again */ }
    if (!next.error) {
      await notify($, prev, next, now)
      await prune($, next, now)
      await updatePrefs($, now, p => p) // drop ended snoozes and gone sessions
      void classify($, st, next, now)
    }
  } catch { /* the next tick retries */ } finally { st.busy = false }
}

async function begin($: any, st: Loop): Promise<void> {
  await renew($, st)
  await tick($, st)
}

/** Every session runs this; one wins the lease and polls, publishes and notifies for the machine. */
export function registerPoller(on: On): void {
  const st: Loop = { leading: false, lastPoll: -Infinity, busy: false, isClassifying: false, status: { body: null, at: 0 } }
  let started = false

  // The reporter owns the bare `session.start` hook; a catch-all matcher lets this one coexist.
  on('session.start', { cwd: /^/ }, async ($, e, next) => {
    const out = await next(e)
    if (!started) {
      started = true
      $.clock.every(RENEW_MS, () => { void renew($, st) })
      $.clock.every(TICK_MS, () => { void tick($, st) })
      void begin($, st)
    }
    return out
  })
}
