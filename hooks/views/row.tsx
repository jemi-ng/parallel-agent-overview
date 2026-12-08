import { dueLabel, shortAge, truncate, waitingText } from '../core/format'
import { groupSessions, projectFor, sortRows } from '../core/group'
import { surfaceLabel, type Prefs } from '../core/prefs'
import type { BoardSession, Column, Snapshot } from '../core/types'

/** How far a desktop draws a plain Button's text in from its edge, in cells: its native button's padding. */
export const BUTTON_INSET = 0.5

export const UNKNOWN_COPY = 'Status unknown: this session started before Agent Inbox was running.'
export const HISTORY_COPY = 'Desktop history unavailable: showing running sessions only.'
export const EMPTY_COPY = 'No sessions running. Start one and it shows up here.'

/** No theme key holds a soft amber; the terminal draws no alpha, so it keeps the amber text alone. */
const QUESTION_TINT = 'rgba(217, 119, 6, 0.14)'

/**
 * Project tile tints: muted low-alpha fills (no theme key is soft enough to sit behind text), each paired
 * with a theme key for the initial, which is all the terminal draws since it has no alpha.
 * No amber or red: those mean Needs you and due soon.
 */
const TILE_TINTS: readonly { fill: string; ink: string }[] = [
  { fill: 'rgba(59, 130, 246, 0.16)', ink: 'suggestion' },
  { fill: 'rgba(139, 92, 246, 0.16)', ink: 'merged' },
  { fill: 'rgba(20, 184, 166, 0.16)', ink: 'planMode' },
  { fill: 'rgba(100, 116, 139, 0.18)', ink: 'subtle' },
  { fill: 'rgba(236, 72, 153, 0.14)', ink: 'remember' },
  { fill: 'rgba(34, 197, 94, 0.14)', ink: 'success' },
]

/** The No folder tile: a low-alpha grey fill with dim ink. */
const NEUTRAL_TILE = { fill: 'rgba(127, 127, 127, 0.16)', ink: 'inactive' }

const TILE_WIDTH = 3

export type SnoozeFor = '30m' | '2h' | 'change'

export const SNOOZE_OPTIONS: readonly { value: SnoozeFor; label: string }[] = [
  { value: '30m', label: '30 min' },
  { value: '2h', label: '2 h' },
  { value: 'change', label: 'Until it changes' },
]

/** What every view draws with: the surface's elements and the snapshot's context. */
export type ViewCtx = {
  E: any
  surface: string
  now: number
  cols: number
  /** The snapshot with snoozed and cleared sessions taken out. */
  snapshot: Snapshot
  /** Snoozed sessions, for the Needs you tab's snoozed list. */
  snoozed: BoardSession[]
  /** No session at all, before snoozes and Clear done hide any. */
  isEmpty: boolean
  prefs: Prefs
  dueOf: (s: BoardSession) => string | undefined
  onOpen: (s: BoardSession) => void
  onSnooze: (s: BoardSession, until: SnoozeFor) => Promise<void> | void
  onUnsnooze: (s: BoardSession) => Promise<void> | void
}

export type RowOpts = {
  /** False where a group label already names the project. */
  isProjectShown?: boolean
  /** Drawn in the snoozed list: Unsnooze instead of the snooze picker. */
  isSnoozed?: boolean
}

export const countOf = (snap: Snapshot, column: Column): number =>
  snap.sessions.filter(s => s.column === column).length

/** Local midnight of the day `now` falls on. */
export const midnightOf = (now: number): number => {
  const d = new Date(now)
  d.setHours(0, 0, 0, 0)
  return d.getTime()
}

/** Done sessions finished since local midnight. */
export const doneToday = (c: ViewCtx): number =>
  c.snapshot.sessions.filter(s => s.column === 'done' && s.since >= midnightOf(c.now)).length

export const projectOf = (c: ViewCtx, s: BoardSession) => c.snapshot.projects[s.id] ?? projectFor(s.cwd, null)

/** Whether the surface reveals on hover: the desktop app; the terminal has no pointer. */
const hasHover = (c: ViewCtx) => c.surface === 'desktop'
/** A plain Button insets its text on the desktop; lines beneath it line up with that. */
const insetOf = (c: ViewCtx) => (c.surface === 'desktop' ? BUTTON_INSET : 0)

/** A stable small hash of a string, for picking a tint. */
const hash = (text: string): number => {
  let h = 0
  for (const ch of text) h = (h * 31 + ch.codePointAt(0)!) >>> 0
  return h
}

/** The session tile: a small fixed square holding the session name's initial, tinted per project (grey for No folder). */
function tile(c: ViewCtx, s: BoardSession) {
  const { Box, Text } = c.E
  const p = projectOf(c, s)
  const tint = p.key === 'none' ? NEUTRAL_TILE : TILE_TINTS[hash(p.key) % TILE_TINTS.length]!
  const initial = ([...s.name].find(ch => /[\p{L}\p{N}]/u.test(ch)) ?? '?').toUpperCase()
  return (
    <Box key={`tile-${s.id}`} width={TILE_WIDTH} height={1} flexShrink={0} alignSelf="flex-start" justifyContent="center"
      backgroundColor={c.surface === 'terminal' ? undefined : tint.fill}>
      <Text color={tint.ink} weight="semibold">{initial}</Text>
    </Box>
  )
}

/** Line 3, by column: the quoted question, the start of the first prompt, or the app's wrap-up line. */
function detail(c: ViewCtx, s: BoardSession) {
  const { Box, Text } = c.E
  const inset = insetOf(c)
  if (s.column === 'needs') {
    const question = waitingText(s)
    if (!question) return null
    const tint = c.surface === 'terminal' ? undefined : QUESTION_TINT
    return (
      <Box marginLeft={inset} backgroundColor={tint} paddingX={tint ? 1 : 0}>
        <Text color="warning" weight="semibold" wrap="truncate-end">{question}</Text>
      </Box>
    )
  }
  const text = s.column === 'working' ? s.firstPrompt : s.summary
  if (!text) return null
  return <Box paddingLeft={inset}><Text dimColor wrap="truncate-end">{text}</Text></Box>
}

/** The Snooze picker: hidden until the row is hovered where there is hover, else always shown. */
function snoozePicker(c: ViewCtx, s: BoardSession) {
  const { Box, Select } = c.E
  const isHidden = hasHover(c)
  return (
    <Box flexShrink={0} display={isHidden ? 'none' : 'flex'} hover={isHidden ? { display: 'flex' } : undefined}>
      <Select key={`snooze-${s.id}`} label="Snooze" options={SNOOZE_OPTIONS}
        onSelect={(v: string) => c.onSnooze(s, v as SnoozeFor)} />
    </Box>
  )
}

/** One session: tile, name and short age; project, where it runs, deadline; then line 3 by column. */
export function row(c: ViewCtx, s: BoardSession, cols: number, o: RowOpts = {}) {
  const { Box, Text, Button } = c.E
  const age = shortAge(s.since, c.now)
  /** Less the tile and its gap, the age and its gap, the `?` and its gap, and the button's inset. */
  const name = truncate(s.name, Math.max(4, cols - (TILE_WIDTH + 1) - (age.length + 1) - (s.isUnknown ? 2 : 0) - 1))
  const owner = projectOf(c, s)
  const project = o.isProjectShown !== false && owner.key !== 'none' ? owner.label : ''
  const where = surfaceLabel(s)
  const due = dueLabel(c.dueOf(s), c.now)
  const inset = insetOf(c)
  /** Where there is hover, the picker shows beside the age on hover; elsewhere on a line of its own, so the name keeps its room. */
  const isSnoozable = !o.isSnoozed && s.column === 'needs'

  return (
    <Box key={`row-${s.id}`} flexDirection="row" columnGap={1} marginBottom={1}>
      {tile(c, s)}
      <Box flexDirection="column" flexGrow={1} width={0}>
        <Box flexDirection="row" columnGap={1}>
          <Box flexDirection="row" columnGap={1} flexGrow={1} width={0}>
            <Button key={`open-${s.id}`} plain onPress={() => c.onOpen(s)}>{name}</Button>
            {s.isUnknown && <Text dimColor>?</Text>}
          </Box>
          {isSnoozable && hasHover(c) && snoozePicker(c, s)}
          <Text dimColor>{age}</Text>
        </Box>
        {s.isUnknown && hasHover(c) && (
          <Box display="none" hover={{ display: 'flex' }} paddingLeft={inset}>
            <Text dimColor>{UNKNOWN_COPY}</Text>
          </Box>
        )}
        {(project || where || due) && <Box flexDirection="row" columnGap={2} paddingLeft={inset}>
          {project && <Text dimColor wrap="truncate-end">{project}</Text>}
          {where && <Text dimColor wrap="truncate-end">{where}</Text>}
          {due && (due.isSoon
            ? <Text color="error" wrap="truncate-end">{due.text}</Text>
            : <Text dimColor wrap="truncate-end">{due.text}</Text>)}
        </Box>}
        {detail(c, s)}
        {isSnoozable && !hasHover(c) && snoozePicker(c, s)}
        {o.isSnoozed && (
          <Box flexDirection="row">
            <Button key={`unsnooze-${s.id}`} plain dimColor onPress={() => c.onUnsnooze(s)}>Unsnooze</Button>
          </Box>
        )}
      </Box>
    </Box>
  )
}

/** A dim label over a group of rows, lined up with the names beside their tiles. */
function groupLabel(c: ViewCtx, label: string) {
  const { Box, Text } = c.E
  return <Box paddingLeft={insetOf(c) + TILE_WIDTH + 1} marginBottom={1}><Text dimColor>{label}</Text></Box>
}

/**
 * The rows of `column` among `pool`: under Status a flat list in `sortRows` order; under Project one dim
 * label per project, in the order `groupSessions` gives the whole pool, so groups line up across columns.
 */
export function groupedRows(c: ViewCtx, pool: BoardSession[], column: Column, cols: number) {
  const { Box } = c.E
  if (c.prefs.grouping !== 'project') {
    return sortRows(pool.filter(s => s.column === column), c.dueOf, c.now).map(s => row(c, s, cols))
  }
  const groups = groupSessions(pool, 'project', {
    project: s => projectOf(c, s),
    theme: s => ({ key: '', label: '', due: c.dueOf(s) }),
  }, c.now)
  return groups.filter(g => g.rows[column].length > 0).map(g => (
    <Box flexDirection="column">
      {groupLabel(c, g.label)}
      {g.rows[column].map(s => row(c, s, cols, { isProjectShown: false }))}
    </Box>
  ))
}

/** Neutral grey, so Working stays neutral; it pulses only where the viewer allows motion. */
const PULSE_SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8" width="8" height="8">'
  + '<style>@keyframes p{0%,100%{opacity:1}50%{opacity:.25}}'
  + '@media (prefers-reduced-motion: no-preference){circle{animation:p 1.6s ease-in-out infinite}}</style>'
  + '<circle cx="4" cy="4" r="3" fill="#8a8a8a"/></svg>'

/** The pulsing Working dot: an animated Svg; a still `●` on the terminal, whose elements have no Svg. */
export function pulse(c: ViewCtx) {
  const { Text, Svg } = c.E
  if (c.surface === 'terminal' || !Svg) return <Text dimColor>●</Text>
  return <Svg source={PULSE_SVG} alt="Running" width={8} height={8} isInteractive />
}

/** A tab's or column's words: `N Needs you` (count amber), `N Working`, `N Done`; just the name at 0. */
export function headingParts(c: ViewCtx, column: Column): unknown[] {
  const { Text } = c.E
  if (column === 'needs') {
    const n = countOf(c.snapshot, 'needs')
    return n > 0 ? [<Text color="warning">{String(n)}</Text>, ' Needs you'] : ['Needs you']
  }
  if (column === 'working') {
    const n = countOf(c.snapshot, 'working')
    return [n > 0 ? `${n} Working` : 'Working']
  }
  const n = countOf(c.snapshot, 'done')
  return [n > 0 ? `${n} Done` : 'Done']
}

/** The refresh error above the rows, or nothing. */
export function errorLine(c: ViewCtx) {
  const { Box, Text } = c.E
  return c.snapshot.error ? <Box marginBottom={1}><Text>{c.snapshot.error}</Text></Box> : null
}

/** Dim footers: desktop history missing; on a surface without hover, the unknown-status copy. */
export function footers(c: ViewCtx) {
  const { Box, Text } = c.E
  const isUnknown = !hasHover(c) && c.snapshot.sessions.some(s => s.isUnknown)
  const isHistoryMissing = c.snapshot.appSource === 'unavailable'
  if (!isUnknown && !isHistoryMissing) return null
  return (
    <Box flexDirection="column" marginTop={1}>
      {isUnknown && <Text dimColor>? {UNKNOWN_COPY}</Text>}
      {isHistoryMissing && <Text dimColor>{HISTORY_COPY}</Text>}
    </Box>
  )
}
