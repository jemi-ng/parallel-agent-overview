import type { On } from 'claude-code'
import { openTarget } from './core/open'
import type { BoardSession, Snapshot } from './core/types'
import { PANES_PREFIX, readDues, readSnapshot } from './store'
import type { ViewCtx } from './views/row'
import { inboxView } from './views/inbox'
import { boardView } from './views/board'
import { widgetView } from './views/widget'

export const PANE = 'agent-inbox'
const TITLE = 'Agent inbox'
const REFRESH_MS = 3_000
const HEARTBEAT_MS = 5_000

type PaneState = {
  isDoneOpen: boolean
  toggled: Set<string>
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
    const seen = snap ? JSON.stringify([snap.at, snap.error ?? '', snap.sessions.length]) : 'none'
    if (seen === st.seen) return
    st.seen = seen
    const n = snap ? snap.sessions.filter(s => s.column === 'needs').length : 0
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

function toggleDone($: any, st: PaneState): void {
  st.isDoneOpen = !st.isDoneOpen
  $.ui.invalidate('ui.render')
}

function toggleGroup($: any, st: PaneState, key: string): void {
  if (st.toggled.has(key)) st.toggled.delete(key)
  else st.toggled.add(key)
  $.ui.invalidate('ui.render')
}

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
  const c: ViewCtx = {
    E: $.ui.resolve(e),
    surface: e.surface,
    now: Number(await $.clock.now()),
    cols: Math.max(24, Number(e.props?.bodyColumns ?? 40)),
    snapshot,
    dueOf: s => dues[s.id],
    onOpen: s => { void openSession($, s) },
  }
  const placement = e.props?.placement
  if (placement === 'widget') return widgetView(c)
  if (placement === 'full') return boardView(c, { toggled: st.toggled, onToggleGroup: key => toggleGroup($, st, key) })
  return inboxView(c, {
    isDoneOpen: st.isDoneOpen,
    onToggleDone: () => toggleDone($, st),
    onOpenBoard: () => { void openPane($, true) },
  })
}

/** `/inbox`, `/inbox board`, the pane in its three seats, the badge and the pane heartbeat. */
export function registerPane(on: On): void {
  const st: PaneState = { isDoneOpen: false, toggled: new Set(), isBeating: false, seen: null }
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
    }
    return out
  })

  on('command.run', { command: 'inbox' }, async ($, e) => {
    await openPane($, (e.args ?? '').trim().toLowerCase() === 'board')
    return {}
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => draw($, e, st))
}
