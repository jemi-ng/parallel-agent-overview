import { projectFor } from './core/group'
import type { On } from 'claude-code'
import { openTarget } from './core/open'
import { SNOOZE_2_H, SNOOZE_30_MIN, applyPrefs, markDone, needsCount, startReview, type Prefs } from './core/prefs'
import type { BoardSession, Column, Snapshot } from './core/types'
import { PANES_PREFIX, readPrefs, readSnapshot, readThemeState, updatePrefs, type ThemeState } from './store'
import { localDay, normalizeThemeName, parseDeadline, dueDate, type ThemeDue, type ThemeEntry } from './core/themes'
import { APP_GROUPS_KEY, APP_SECTION_OF_KEY, clearThemeDeadline, followAppSection, ensureRules, rethemeAll, setSessionTheme, setThemeDeadline } from './themes'
import { FOLLOW_APP, UNSORTED_VALUE, themeFromValue, type SnoozeFor, type ThemeEdit, type ViewCtx } from './views/row'
import { inboxView, type Grouping, type InboxOpts } from './views/inbox'
import { boardView } from './views/board'
import { widgetView } from './views/widget'
import { evalAnswer } from './eval'
import { demoData } from './core/demo'

export const PANE = 'agent-inbox'
const TITLE = 'Agent inbox'
const REFRESH_MS = 3_000
const HEARTBEAT_MS = 5_000

type PaneState = {
  /** This pane's tab; null until the first draw with sessions picks Needs you or Working. */
  tab: Column | null
  isSettingsOpen: boolean
  isSnoozedOpen: boolean
  /** Sections folded in this pane, by scope and group key; all open again on reload. */
  folded: Set<string>
  /** Whether this session wrote a heartbeat it has not removed yet. */
  isBeating: boolean
  /** What the last refresh saw, to redraw and re-badge only on change. */
  seen: string | null
  /** The theme and deadline editors open in this pane. */
  edit: ThemeEdit
  /** `/inbox demo`: this chat's views draw made-up sessions and save nothing. */
  isDemo: boolean
  /** Section and deadline changes made in demo, kept in this chat only. */
  demoThemes: Record<string, ThemeEntry>
  demoDues: Record<string, ThemeDue>
  /** The ⋯ settings as changed in demo, over the real prefs; null until one is changed. */
  demoPrefs: Prefs | null
}

/** Wide enough for three columns: the app's expand button widens the dock rather than seating it full. */
const BOARD_MIN_COLS = 100
const EMPTY: Snapshot = { at: 0, sessions: [], projects: {} }

async function openPane($: any, isFull: boolean): Promise<void> {
  await $.ui.open(isFull ? { id: PANE, title: TITLE, placement: 'full' } : { id: PANE, title: TITLE })
}

/**
 * Show the pane as the board, or docked when left out. The app seats a form only when it first shows a pane,
 * so an open pane is closed and opened again in the new form.
 */
async function reopenAs($: any, placement?: 'full'): Promise<void> {
  await $.ui.close({ id: PANE })
  await $.ui.open(placement ? { id: PANE, title: TITLE, placement } : { id: PANE, title: TITLE })
}

/** Badge and redraw when the snapshot changed. */
async function refresh($: any, st: PaneState): Promise<void> {
  if (st.isDemo) return
  try {
    const snap = await readSnapshot($)
    const now = Number(await $.clock.now())
    let prefs = await readPrefs($)
    // The first time: replies already finished count as done; from now on each new one needs you.
    if (prefs.reviewFrom === undefined) prefs = await updatePrefs($, now, p => startReview(p, now))
    const themes = await readThemeState($)
    const n = snap ? needsCount(snap.sessions, prefs, now) : 0
    // Prefs and themes too: another pane's snooze, toggle or theme change redraws this one.
    const seen = snap ? JSON.stringify([snap.at, snap.error ?? '', snap.sessions.length, n, prefs, themes]) : 'none'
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

function toggleFold($: any, st: PaneState, key: string): void {
  if (!st.folded.delete(key)) st.folded.add(key)
  $.ui.invalidate('ui.render')
}

function toggleSnoozed($: any, st: PaneState): void {
  st.isSnoozedOpen = !st.isSnoozedOpen
  $.ui.invalidate('ui.render')
}

/**
 * Change the shared prefs, then redraw and re-badge here; other panes follow on their next refresh.
 * In demo the change stays in this chat's memory and nothing is written.
 */
async function changePrefs($: any, st: PaneState, change: (p: Prefs, now: number) => Prefs): Promise<void> {
  try {
    const now = Number(await $.clock.now())
    if (st.isDemo) st.demoPrefs = change(st.demoPrefs ?? await readPrefs($), now)
    else await updatePrefs($, now, p => change(p, now))
  } catch { /* nothing written; the button stays as it was */ }
  st.seen = null
  await refresh($, st)
  $.ui.invalidate('ui.render')
}

/** After a theme or deadline write: redraw and re-badge here. */
async function redraw($: any, st: PaneState): Promise<void> {
  st.seen = null
  await refresh($, st)
  $.ui.invalidate('ui.render')
}

/** Open a row's picker on desktop (one at a time), or close it with a null id. */
function startPick($: any, st: PaneState, id: string | null, kind: 'snooze' | 'theme'): void {
  st.edit.picking = id ? { id, kind } : null
  $.ui.invalidate('ui.render')
}

/** Move a session to a section: the store's, or in demo this chat's memory. */
async function writeTheme($: any, st: PaneState, id: string, entry: ThemeEntry): Promise<void> {
  if (st.isDemo) { st.demoThemes[id] = entry; return }
  if (entry.source === 'group') await followAppSection($, id, entry.theme)
  else await setSessionTheme($, id, entry.theme)
}

/** Set (or with null, clear) a section's deadline by hand: the store's, or in demo this chat's memory. */
async function writeDue($: any, st: PaneState, theme: string, due: string | null): Promise<void> {
  if (st.isDemo) { st.demoDues[theme] = due ? { due, source: 'manual' } : { cleared: true, source: 'manual' }; return }
  if (due) await setThemeDeadline($, theme, due)
  else await clearThemeDeadline($, theme)
}

/** The app section a session is in, if any. */
async function appSectionOf($: any, st: PaneState, id: string): Promise<string | undefined> {
  if (st.isDemo) {
    const now = Number(await $.clock.now())
    return demoData(now, localDay(now)).sectionOf[id]
  }
  const app = await $.store.get(APP_SECTION_OF_KEY)
  const section = app && typeof app === 'object' ? (app as Record<string, unknown>)[id] : undefined
  return typeof section === 'string' && section ? section : undefined
}

/** A pick in a row's Theme select: a theme moves the session by hand; `New theme…` swaps in the name input. */
async function pickTheme($: any, st: PaneState, s: BoardSession, value: string): Promise<void> {
  const theme = themeFromValue(value)
  st.edit.picking = null
  if (value === UNSORTED_VALUE) { $.ui.invalidate('ui.render'); return }
  if (value === FOLLOW_APP) {
    const section = await appSectionOf($, st, s.id)
    if (section) {
      try { await writeTheme($, st, s.id, { theme: section, source: 'group' }) } catch { /* the select shows the stored section again */ }
    }
    await redraw($, st)
    return
  }
  if (theme === null) {
    st.edit.newThemeFor = s.id
    $.ui.invalidate('ui.render')
    return
  }
  try { await writeTheme($, st, s.id, { theme, source: 'manual' }) } catch { /* the select shows the stored theme again */ }
  await redraw($, st)
}

/** Enter in the new theme input: save the typed name by hand; an empty one just closes the input. */
async function newTheme($: any, st: PaneState, s: BoardSession, text: string, themes: string[]): Promise<void> {
  st.edit.newThemeFor = null
  const name = normalizeThemeName(text, themes)
  if (name) {
    try { await writeTheme($, st, s.id, { theme: name, source: 'manual' }) } catch { /* the select shows the stored theme again */ }
  }
  await redraw($, st)
}

function editDeadline($: any, st: PaneState, theme: string, scope: string): void {
  st.edit = { ...st.edit, deadline: { theme, scope }, deadlineText: '', isDeadlineInvalid: false, month: undefined }
  $.ui.invalidate('ui.render')
}

function cancelDeadline($: any, st: PaneState): void {
  st.edit = { ...st.edit, deadline: null, deadlineText: '', isDeadlineInvalid: false }
  $.ui.invalidate('ui.render')
}

/** Save or Enter in the deadline editor: a date like `Dec 20` is set by hand, anything else says how to write one. */
async function saveDeadline($: any, st: PaneState, text: string): Promise<void> {
  const target = st.edit.deadline
  if (!target) return
  const due = parseDeadline(text, localDay(Number(await $.clock.now())))
  if (!due) {
    st.edit = { ...st.edit, deadlineText: text, isDeadlineInvalid: true }
    $.ui.invalidate('ui.render')
    return
  }
  try { await writeDue($, st, target.theme, due) } catch { /* the label shows the stored deadline */ }
  st.edit = { ...st.edit, deadline: null, deadlineText: '', isDeadlineInvalid: false }
  await redraw($, st)
}

async function clearDeadline($: any, st: PaneState, theme: string): Promise<void> {
  try { await writeDue($, st, theme, null) } catch { /* the label shows the stored deadline */ }
  await redraw($, st)
}

async function retheme($: any, st: PaneState): Promise<void> {
  try { await rethemeAll($) } catch { /* themes stay as they were */ }
  await redraw($, st)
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
const toggleSort = (p: Prefs): Prefs => ({ ...p, sortBy: p.sortBy === 'waiting' ? 'deadline' : 'waiting' })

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

export const DEMO_ON = 'Showing made-up sessions in this chat. Type /inbox demo again to go back.'
export const DEMO_OFF = 'Back to your sessions.'

/** `/inbox demo`: swap this chat's views to made-up sessions, or back; open the inbox to show them. */
async function toggleDemo($: any, st: PaneState): Promise<string> {
  st.isDemo = !st.isDemo
  st.tab = null
  st.seen = null
  st.edit = { picking: null, newThemeFor: null, deadline: null, deadlineText: '', isDeadlineInvalid: false }
  st.demoThemes = {}
  st.demoDues = {}
  st.demoPrefs = null
  if (st.isDemo) {
    const now = Number(await $.clock.now())
    const d = demoData(now, localDay(now))
    const n = d.snapshot.sessions.filter(s => s.column === 'needs').length
    $.ui.status(`${n} need you`)
  } else {
    await refresh($, st)
  }
  $.ui.invalidate('ui.render')
  await openPane($, false)
  return st.isDemo ? DEMO_ON : DEMO_OFF
}

type BoardData = { snapshot: Snapshot; themes: ThemeState; groupNames: unknown; sectionOf: Record<string, string>; prefs: Prefs }

/** What the views draw: the shared store's, or `/inbox demo`'s made-up sessions (with the real prefs, or the demo's own once changed). */
async function boardData($: any, st: PaneState, now: number): Promise<BoardData> {
  const prefs = await readPrefs($)
  if (st.isDemo) {
    const d = demoData(now, localDay(now))
    const themes: ThemeState = {
      themes: { ...d.themes.themes, ...st.demoThemes },
      dues: { ...d.themes.dues, ...st.demoDues },
    }
    return { snapshot: d.snapshot, themes, groupNames: d.appGroups, sectionOf: d.sectionOf,
      prefs: { ...(st.demoPrefs ?? prefs), snoozed: {}, clearedDone: {}, markedDone: {}, reviewFrom: undefined } }
  }
  const heldOf = await $.store.get(APP_SECTION_OF_KEY)
  return {
    snapshot: (await readSnapshot($)) ?? EMPTY,
    themes: await readThemeState($),
    groupNames: await $.store.get(APP_GROUPS_KEY),
    sectionOf: heldOf && typeof heldOf === 'object' ? heldOf as Record<string, string> : {},
    prefs,
  }
}

/** In demo, a change that can't be kept in memory (snooze, clear, re-sort, jump) says it wasn't saved. */
function demoNotice($: any): void {
  $.ui.toast('Demo: changes are not saved.')
}

async function draw($: any, e: any, st: PaneState) {
  const now = Number(await $.clock.now())
  const { snapshot, themes, groupNames, sectionOf, prefs } = await boardData($, st, now)
  // A fallback section is the session's folder: read the label as it is now, so a renamed one (a home folder) follows.
  const sectionOfSession = (s: BoardSession) => {
    const t = themes.themes[s.id]
    return t?.source === 'fallback' ? snapshot.projects[s.id]?.label ?? projectFor(s.cwd, null).label : t?.theme
  }
  // The sections of listed sessions, plus hand-picked ones kept after their session ended.
  const themeNames = [...new Set([
    ...snapshot.sessions.map(sectionOfSession).filter((t): t is string => !!t),
    ...Object.values(themes.themes).filter(t => t.source === 'manual').map(t => t.theme),
    ...(Array.isArray(groupNames) ? groupNames.filter((g): g is string => typeof g === 'string' && g !== '') : []),
  ])]
    .sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }))
  const isDemo = st.isDemo
  const { visible, snoozed } = applyPrefs(snapshot.sessions, prefs, now)
  const c: ViewCtx = {
    E: $.ui.resolve(e),
    surface: e.surface,
    now,
    cols: Math.max(24, Number(e.props?.bodyColumns ?? 40)),
    snapshot: { ...snapshot, sessions: visible },
    snoozed,
    isEmpty: snapshot.sessions.length === 0,
    isDemo,
    prefs,
    dueOf: s => { const t = sectionOfSession(s); return t ? dueDate(themes.dues[t]) : undefined },
    onOpen: s => { if (isDemo) demoNotice($); else void openSession($, s) },
    onSnooze: (s, until) => { st.edit.picking = null; if (isDemo) { demoNotice($); $.ui.invalidate('ui.render'); return } return changePrefs($, st, snoozeTo(s, until)) },
    onStartPick: (s, kind) => startPick($, st, s.id, kind),
    onCancelPick: () => startPick($, st, null, 'theme'),
    onUnsnooze: s => isDemo ? demoNotice($) : changePrefs($, st, unsnooze(s)),
    onMarkDone: s => isDemo ? demoNotice($) : changePrefs($, st, markDone(s)),
    themeOf: sectionOfSession,
    overriddenAppSection: s => {
      const app = sectionOf[s.id]
      return app && themes.themes[s.id]?.source !== 'group' ? app : undefined
    },
    themeNames,
    themeDueOf: theme => dueDate(themes.dues[theme]),
    edit: st.edit,
    onPickTheme: (s, value) => pickTheme($, st, s, value),
    onNewTheme: (s, text) => newTheme($, st, s, text, themeNames),
    onEditDeadline: (theme, scope) => editDeadline($, st, theme, scope),
    onDeadlineText: text => { st.edit.deadlineText = text },
    onSaveDeadline: text => saveDeadline($, st, text),
    onCancelDeadline: () => cancelDeadline($, st),
    onShowMonth: month => { st.edit.month = month; $.ui.invalidate('ui.render') },
    onClearDeadline: theme => clearDeadline($, st, theme),
    isFolded: key => st.folded.has(key),
    onToggleFold: key => toggleFold($, st, key),
  }
  const placement = e.props?.placement
  if (placement === 'widget') return widgetView(c, () => reopenAs($))
  // The pane opens on Needs you if anything waits, else Working; from then on the tab is the person's.
  if (st.tab === null && !c.isEmpty) st.tab = visible.some(s => s.column === 'needs') ? 'needs' : 'working'
  const o: InboxOpts = {
    tab: st.tab ?? 'needs',
    isSettingsOpen: st.isSettingsOpen,
    isSnoozedOpen: st.isSnoozedOpen,
    onTab: tab => pickTab($, st, tab),
    onToggleSettings: () => toggleSettings($, st),
    onToggleSnoozed: () => toggleSnoozed($, st),
    onToggleNotify: () => changePrefs($, st, toggleNotify),
    onToggleAutoOpen: () => changePrefs($, st, toggleAutoOpen),
    onGroupBy: grouping => changePrefs($, st, groupBy(grouping)),
    onToggleSort: () => changePrefs($, st, toggleSort),
    onClearDone: () => isDemo ? demoNotice($) : changePrefs($, st, clearDone(visible.filter(s => s.column === 'done'))),
    onRethemeAll: () => isDemo ? demoNotice($) : retheme($, st),
  }
  return placement === 'full' || c.cols >= BOARD_MIN_COLS ? boardView(c, o) : inboxView(c, o)
}

/** `/inbox rules`: put the example theme rules in place if there are none, and say where they are. */
async function rulesAnswer($: any): Promise<string> {
  try {
    return await ensureRules($)
  } catch {
    return "Couldn't create your theme rules at ~/.claude/skills/agent-inbox-themes/SKILL.md."
  }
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

/** `/inbox`, `/inbox board`, `/inbox rules`, `/inbox eval`, the pane in its three seats, the badge and the pane heartbeat. */
export function registerPane(on: On): void {
  const st: PaneState = {
    tab: null, isSettingsOpen: false, isSnoozedOpen: false, folded: new Set(), isBeating: false, seen: null, isDemo: false, demoThemes: {}, demoDues: {}, demoPrefs: null,
    edit: { picking: null, newThemeFor: null, deadline: null, deadlineText: '', isDeadlineInvalid: false },
  }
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
          argumentHint: 'board | demo | rules | eval',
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
    const arg = (e.args ?? '').trim().toLowerCase()
    if (arg === 'rules') return { text: await rulesAnswer($), isTextDisplayOnly: true }
    if (arg === 'eval') return { text: await evalAnswer($), isTextDisplayOnly: true }
    if (arg === 'demo') return { text: await toggleDemo($, st), isTextDisplayOnly: true }
    if (arg === 'board') {
      await reopenAs($, 'full')
      return {}
    }
    await openPane($, false)
    return {}
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => draw($, e, st))
}
