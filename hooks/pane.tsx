import type { On } from 'claude-code'
import { openTarget } from './core/open'
import { SNOOZE_2_H, SNOOZE_30_MIN, applyPrefs, needsCount, type Prefs } from './core/prefs'
import type { BoardSession, Column, Snapshot } from './core/types'
import { PANES_PREFIX, readDues, readPrefs, readSnapshot, updatePrefs } from './store'
import type { SnoozeFor, ViewCtx } from './views/row'
import { inboxView, type Grouping } from './views/inbox'
import { boardView } from './views/board'
import { widgetView } from './views/widget'

export const PANE = 'agent-inbox'
const TITLE = 'Agent inbox'
const REFRESH_MS = 3_000
const HEARTBEAT_MS = 5_000

type PaneState = {
  /** This pane's tab; null until the first draw with sessions picks Needs you or Working. */
  tab: Column | null
  isSettingsOpen: boolean
  isSnoozedOpen: boolean
  /** Whether this session wrote a heartbeat it has not removed yet. */
  isBeating: boolean
  /** What the last refresh saw, to redraw and re-badge only on change. */
  seen: string | null
}

const EMPTY: Snapshot = { at: 0, sessions: [], projects: {} }

async function openPane($: any, isFull: boolean): Promise<void> {
  await $.ui.open(isFull ? { id: PANE, title: TITLE, placement: 'full' } : { id: PANE, title: TITLE })
}

/** Badge and redraw when the snapshot changed. */
async function refresh($: any, st: PaneState): Promise<void> {
  try {
    const snap = await readSnapshot($)
    const prefs = await readPrefs($)
    const n = snap ? needsCount(snap.sessions, prefs, Number(await $.clock.now())) : 0
    // Prefs too: another pane's snooze or toggle redraws this one.
    const seen = snap ? JSON.stringify([snap.at, snap.error ?? '', snap.sessions.length, n, prefs]) : 'none'
    if (seen === st.seen) return
    st.seen = seen
    $.ui.status(n > 0 ? `${n} need you` : undefined)
    $.ui.invalidate('ui.render')
  } catch { /* the next tick retries */ }
}

/** While the pane is shown here, tell the leader every 5 s so it polls fast; drop the beat once it is not. */
async function heartbeat($: any, st: PaneState): Promise<void> {
  try {
    const key = PANES_PREFIX + String(await $.session.id())
    const panes = (await $.ui.panes()) as readonly { id: string; isShown: boolean; isPlaced: boolean }[]
    if (panes.some(p => p.id === PANE && p.isShown && p.isPlaced)) {
      await $.store.set(key, Number(await $.clock.now()))
      st.isBeating = true
    } else if (st.isBeating) {
      await $.store.delete(key)
      st.isBeating = false
    }
  } catch { /* best effort */ }
}

function pickTab($: any, st: PaneState, tab: Column): void {
  st.tab = tab
  $.ui.invalidate('ui.render')
}

function toggleSettings($: any, st: PaneState): void {
  st.isSettingsOpen = !st.isSettingsOpen
  $.ui.invalidate('ui.render')
}

function toggleSnoozed($: any, st: PaneState): void {
  st.isSnoozedOpen = !st.isSnoozedOpen
  $.ui.invalidate('ui.render')
}

/** Change the shared prefs, then redraw and re-badge here; other panes follow on their next refresh. */
async function changePrefs($: any, st: PaneState, change: (p: Prefs, now: number) => Prefs): Promise<void> {
  try {
    const now = Number(await $.clock.now())
    await updatePrefs($, now, p => change(p, now))
  } catch { /* nothing written; the button stays as it was */ }
  st.seen = null
  await refresh($, st)
  $.ui.invalidate('ui.render')
}

const snoozeTo = (s: BoardSession, until: SnoozeFor) => (p: Prefs, now: number): Prefs => ({
  ...p,
  snoozed: { ...p.snoozed, [s.id]: {
    until: until === 'change' ? 'change' : now + (until === '30m' ? SNOOZE_30_MIN : SNOOZE_2_H),
    column: s.column,
  } },
})

const unsnooze = (s: BoardSession) => (p: Prefs): Prefs => {
  const snoozed = { ...p.snoozed }
  delete snoozed[s.id]
  return { ...p, snoozed }
}

/** Hide every Done row shown now until it finishes again. */
const clearDone = (done: BoardSession[]) => (p: Prefs, now: number): Prefs => ({
  ...p,
  clearedDone: { ...p.clearedDone, ...Object.fromEntries(done.map(s => [s.id, now])) },
})

const toggleNotify = (p: Prefs): Prefs => ({ ...p, notify: !p.notify })
const toggleAutoOpen = (p: Prefs): Prefs => ({ ...p, autoOpen: !p.autoOpen })
const groupBy = (grouping: Grouping) => (p: Prefs): Prefs => ({ ...p, grouping })

async function copyResume($: any, s: BoardSession): Promise<void> {
  const t = openTarget({ ...s, localId: undefined })
  await $.ui.copy({ text: t.kind === 'copy' ? t.text : '' })
  $.ui.toast('Copied resume command')
}

/** Switch the desktop app to the session; copy its resume command when that is not possible. */
async function openSession($: any, s: BoardSession): Promise<void> {
  const target = openTarget(s)
  try {
    if (target.kind === 'open') {
      const r = await $.process.run(['open', target.url])
      if (r.exitCode === 0) return
    }
    await copyResume($, s)
  } catch {
    try { await copyResume($, s) } catch { /* nothing more to try */ }
  }
}

async function draw($: any, e: any, st: PaneState) {
  const snapshot = (await readSnapshot($)) ?? EMPTY
  const dues = await readDues($)
  const prefs = await readPrefs($)
  const now = Number(await $.clock.now())
  const { visible, snoozed } = applyPrefs(snapshot.sessions, prefs, now)
  const c: ViewCtx = {
    E: $.ui.resolve(e),
    surface: e.surface,
    now,
    cols: Math.max(24, Number(e.props?.bodyColumns ?? 40)),
    snapshot: { ...snapshot, sessions: visible },
    snoozed,
    isEmpty: snapshot.sessions.length === 0,
    prefs,
    dueOf: s => dues[s.id],
    onOpen: s => { void openSession($, s) },
    onSnooze: (s, until) => changePrefs($, st, snoozeTo(s, until)),
    onUnsnooze: s => changePrefs($, st, unsnooze(s)),
  }
  const placement = e.props?.placement
  if (placement === 'widget') return widgetView(c, () => { void openPane($, false) })
  if (placement === 'full') return boardView(c)
  // The pane opens on Needs you if anything waits, else Working; from then on the tab is the person's.
  if (st.tab === null && !c.isEmpty) st.tab = visible.some(s => s.column === 'needs') ? 'needs' : 'working'
  return inboxView(c, {
    tab: st.tab ?? 'needs',
    isSettingsOpen: st.isSettingsOpen,
    isSnoozedOpen: st.isSnoozedOpen,
    onTab: tab => pickTab($, st, tab),
    onToggleSettings: () => toggleSettings($, st),
    onToggleSnoozed: () => toggleSnoozed($, st),
    onOpenBoard: () => { void openPane($, true) },
    onToggleNotify: () => changePrefs($, st, toggleNotify),
    onToggleAutoOpen: () => changePrefs($, st, toggleAutoOpen),
    onGroupBy: grouping => changePrefs($, st, groupBy(grouping)),
    onClearDone: () => changePrefs($, st, clearDone(visible.filter(s => s.column === 'done'))),
  })
}

/** A chat starts: show the inbox as a small widget, unless the person turned that off or it is already open. */
async function openWidget($: any): Promise<void> {
  try {
    if (!(await readPrefs($)).autoOpen) return
    const panes = (await $.ui.panes()) as readonly { id: string }[]
    if (panes.some(p => p.id === PANE)) return
    await $.ui.open({ id: PANE, title: TITLE, placement: 'widget' })
  } catch { /* the badge and /inbox still work */ }
}

/** `/inbox`, `/inbox board`, the pane in its three seats, the badge and the pane heartbeat. */
export function registerPane(on: On): void {
  const st: PaneState = { tab: null, isSettingsOpen: false, isSnoozedOpen: false, isBeating: false, seen: null }
  let started = false

  // The reporter owns the bare `session.start` hook and the poller `{ cwd: /^/ }`.
  on('session.start', { cwd: /(?:)/ }, async ($, e, next) => {
    const out = await next(e)
    if (!started) {
      started = true
      try {
        await $.command.register({
          name: 'inbox',
          description: 'Show every Claude Code session: needs you, working, done',
          argumentHint: 'board',
        })
      } catch { /* the board still draws for a pane opened elsewhere */ }
      $.clock.every(REFRESH_MS, () => { void refresh($, st) })
      $.clock.every(HEARTBEAT_MS, () => { void heartbeat($, st) })
      void refresh($, st)
      await openWidget($)
    }
    return out
  })

  on('command.run', { command: 'inbox' }, async ($, e) => {
    await openPane($, (e.args ?? '').trim().toLowerCase() === 'board')
    return {}
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => draw($, e, st))
}
