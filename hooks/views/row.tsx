import { ageLabel, dueLabel, ringFill, truncate, waitingText, waitTone } from '../core/format'
import { groupSessions, projectFor, sortRows } from '../core/group'
import { surfaceLabel, type Prefs } from '../core/prefs'
import type { BoardSession, Column, Snapshot } from '../core/types'
import { localDay, monthGrid, shiftMonth } from '../core/themes'
import { dotSvg, folderSvg, ringSvg, surfaceSvg, TONE_HEX } from './icons'

/** How far a desktop draws a plain Button's text in from its edge, in cells: its native button's padding. */
export const BUTTON_INSET = 0.5

export const UNKNOWN_COPY = 'Status unknown: this session started before Agent Inbox was running.'
export const HISTORY_COPY = 'Desktop history unavailable: showing running sessions only.'
export const EMPTY_COPY = 'No sessions running. Start one and it shows up here.'

/** Project tints for the where-it-runs icon's SVG, picked per folder. No amber or red: those mean Needs you and due soon. */
const TILE_TINTS: readonly { hex: string }[] = [
  { hex: '#3b82f6' }, { hex: '#8b5cf6' }, { hex: '#14b8a6' }, { hex: '#64748b' }, { hex: '#ec4899' }, { hex: '#22c55e' },
]

/** The No folder tint: neutral grey. */
const NEUTRAL_TILE = { hex: '#8a8a8a' }

/** The dot and icon cells; each is followed by a one-column gap. */
const DOT_WIDTH = 1
const ICON_WIDTH = 2
/** The ring needs this many columns of dock; narrower, the gauge keeps its number alone. */
const RING_MIN_COLS = 40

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
  /** Drawing `/inbox demo`'s made-up sessions: a footer line says so. */
  isDemo?: boolean
  prefs: Prefs
  dueOf: (s: BoardSession) => string | undefined
  onOpen: (s: BoardSession) => void
  onSnooze: (s: BoardSession, until: SnoozeFor) => Promise<void> | void
  onUnsnooze: (s: BoardSession) => Promise<void> | void
  /** Mark a Needs you session done: it moves to Done until it changes state again. */
  onMarkDone: (s: BoardSession) => Promise<void> | void
  /** The session's theme, or undefined while it is not sorted yet. */
  themeOf: (s: BoardSession) => string | undefined
  /** Every theme in use, sorted by name. */
  themeNames: string[]
  /** A theme's deadline, or undefined when it has none. */
  themeDueOf: (theme: string) => string | undefined
  /** This pane's open editors. */
  edit: ThemeEdit
  /** The app section of a session moved elsewhere in the inbox, so the picker can offer to follow it again. */
  overriddenAppSection: (s: BoardSession) => string | undefined
  onStartPick: (s: BoardSession, kind: 'snooze' | 'theme') => void
  onCancelPick: () => void
  onPickTheme: (s: BoardSession, value: string) => Promise<void> | void
  onNewTheme: (s: BoardSession, text: string) => Promise<void> | void
  onEditDeadline: (theme: string, scope: string) => void
  onDeadlineText: (text: string) => void
  onSaveDeadline: (text: string) => Promise<void> | void
  onCancelDeadline: () => void
  onShowMonth: (month: string) => void
  onClearDeadline: (theme: string) => Promise<void> | void
  /** Whether this pane has the section keyed `key` (scope, then group key) folded. */
  isFolded: (key: string) => boolean
  onToggleFold: (key: string) => void
}

/** Which session's theme is being typed, and which group label's deadline is being edited. */
export type ThemeEdit = {
  /** The desktop picker opened from a row's hover button; it stays drawn until a pick or Cancel. */
  picking: { id: string; kind: 'snooze' | 'theme' } | null
  newThemeFor: string | null
  deadline: { theme: string; scope: string } | null
  deadlineText: string
  isDeadlineInvalid: boolean
  /** The month the deadline calendar shows, `YYYY-MM`; this month when unset. */
  month?: string
}

/** Theme select values: `theme:<name>` per theme, so no name can collide with `new` for `New theme…`. */
export const NEW_THEME = 'new'
/** Picker value that puts a session back in its app section. */
export const FOLLOW_APP = 'follow-app'
/** Shown as the value of a session not sorted yet; picking it changes nothing. */
export const UNSORTED_VALUE = 'unsorted'
export const themeValue = (theme: string): string => `theme:${theme}`
/** The theme a Theme select value names, or null for `New theme…`. */
export const themeFromValue = (value: string): string | null => (value.startsWith('theme:') ? value.slice(6) : null)
export const NOT_SORTED = 'Not sorted yet'
export const DEMO_LINE = 'Demo: made-up sessions. Type /inbox demo to go back.'
export const DEADLINE_ERROR = 'Use a date like Dec 20.'

export type RowOpts = {
  /** False where a group label already names the project. */
  isProjectShown?: boolean
  /** Drawn in the snoozed list: Unsnooze instead of the snooze picker. */
  isSnoozed?: boolean
  /** False where a group label already shows the theme's deadline. */
  isDueShown?: boolean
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
export const insetOf = (c: ViewCtx) => (c.surface === 'desktop' ? BUTTON_INSET : 0)

/** A stable small hash of a string, for picking a tint. */
const hash = (text: string): number => {
  let h = 0
  for (const ch of text) h = (h * 31 + ch.codePointAt(0)!) >>> 0
  return h
}

/** Whether the surface draws Svg: the desktop app; the terminal's elements have none. */
const hasSvg = (c: ViewCtx) => c.surface !== 'terminal' && !!c.E.Svg

/** The dot cell: an amber dot on Needs-you rows (`●` on the terminal); empty elsewhere, so text lines up. */
function rowDot(c: ViewCtx, s: BoardSession) {
  const { Box, Text, Svg } = c.E
  const dot = s.column !== 'needs' ? null
    : hasSvg(c) ? <Svg source={dotSvg(TONE_HEX.warning)} width={8} height={8} alt="Needs you" />
    : <Text color="warning">●</Text>
  return <Box width={DOT_WIDTH} height={1} flexShrink={0} alignItems="center" justifyContent="center">{dot}</Box>
}

/** The session's project tint: stable per folder, grey for No folder. */
function tintOf(c: ViewCtx, s: BoardSession): string {
  const p = projectOf(c, s)
  return (p.key === 'none' ? NEUTRAL_TILE : TILE_TINTS[hash(p.key) % TILE_TINTS.length]!).hex
}

/** The icon cell: where the session runs, tinted per project (grey for No folder); the terminal leaves it empty. */
function rowIcon(c: ViewCtx, s: BoardSession) {
  const { Box, Svg } = c.E
  const where = surfaceLabel(s)
  return (
    <Box width={ICON_WIDTH} height={1} flexShrink={0} alignItems="center" justifyContent="center">
      {hasSvg(c) && where && <Svg source={surfaceSvg(where, tintOf(c, s))} width={14} height={14} alt={where} />}
    </Box>
  )
}

/** The folder on line 3: a folder in the row icon's tint, then the name; the terminal marks it with a trailing slash. */
function folderLabel(c: ViewCtx, s: BoardSession, project: string) {
  const { Box, Text, Svg } = c.E
  if (!hasSvg(c)) return <Text dimColor wrap="truncate-end">{`${project}/`}</Text>
  return (
    <Box flexDirection="row" columnGap={1} alignItems="center" flexShrink={1} minWidth={0}>
      <Svg source={folderSvg(tintOf(c, s))} width={14} height={14} alt="Folder" />
      <Text dimColor wrap="truncate-end">{project}</Text>
    </Box>
  )
}

/** The wait gauge: a ring filling toward 60 min over the wait in the same colour; on the terminal or a narrow dock, the number alone. */
function gauge(c: ViewCtx, s: BoardSession, cols: number) {
  const { Box, Text, Svg } = c.E
  const tone = waitTone(s.since, c.now)
  const age = ageLabel(s.since, c.now, s.column)
  return (
    <Box flexDirection="column" flexShrink={0} alignItems="center">
      {hasSvg(c) && cols >= RING_MIN_COLS && (
        <Svg source={ringSvg(ringFill(s.since, c.now), TONE_HEX[tone])} width={22} height={22}
          alt={`Waiting ${age}`} />
      )}
      <Text color={tone}>{age}</Text>
    </Box>
  )
}

/**
 * Line 2, by column: the quoted question in normal colour, the start of the first prompt, or the app's wrap-up line.
 * A Needs you row with no question is a reply to look at: its wrap-up line, dim.
 */
function detail(c: ViewCtx, s: BoardSession) {
  const { Box, Text } = c.E
  const inset = insetOf(c)
  if (s.column === 'needs') {
    const question = waitingText(s)
    if (question) return <Box paddingLeft={inset}><Text wrap="truncate-end">{question}</Text></Box>
  }
  const text = s.column === 'working' ? s.firstPrompt : s.summary
  if (!text) return null
  return <Box paddingLeft={inset}><Text dimColor wrap="truncate-end">{text}</Text></Box>
}

function markDoneButton(c: ViewCtx, s: BoardSession) {
  const { Button } = c.E
  return <Button key={`mark-done-${s.id}`} plain dimColor onPress={() => c.onMarkDone(s)}>Mark done</Button>
}

function snoozeSelect(c: ViewCtx, s: BoardSession) {
  const { Select } = c.E
  return <Select key={`snooze-${s.id}`} label="Snooze" options={SNOOZE_OPTIONS}
    onSelect={(v: string) => c.onSnooze(s, v as SnoozeFor)} />
}

/** `Theme: <name>`: the themes in use, then `New theme…`. */
function themeSelect(c: ViewCtx, s: BoardSession) {
  const { Select } = c.E
  const current = c.themeOf(s)
  const app = c.overriddenAppSection(s)
  const options = [
    ...(current ? [] : [{ value: UNSORTED_VALUE, label: NOT_SORTED }]),
    ...c.themeNames.map(t => ({ value: themeValue(t), label: t })),
    ...(app ? [{ value: FOLLOW_APP, label: `Follow app section (${app})` }] : []),
    { value: NEW_THEME, label: 'New section…' },
  ]
  return <Select key={`theme-${s.id}`} label="Section" options={options}
    value={current ? themeValue(current) : UNSORTED_VALUE}
    onSelect={(v: string) => c.onPickTheme(s, v)} />
}

/** Typing a new theme for `s`: Enter saves; an empty name leaves the theme as it was. */
function newThemeInput(c: ViewCtx, s: BoardSession) {
  const { Box, Input } = c.E
  return (
    <Box flexDirection="row" paddingLeft={insetOf(c)}>
      <Input key={`new-theme-${s.id}`} placeholder="Section name" autoFocus
        onSubmit={(v: string) => c.onNewTheme(s, v)} />
    </Box>
  )
}

/** A line of its own, for a surface without hover. */
function line(c: ViewCtx, el: unknown) {
  const { Box } = c.E
  return <Box flexShrink={0} flexDirection="row">{el}</Box>
}

/**
 * Where there is hover: Snooze and Theme buttons at the end of line 3, hidden until the row is hovered.
 * A press opens that picker for good (until a pick or Cancel): a Select hidden on hover would lose its
 * anchor as soon as its list opened outside the row.
 */
function hoverPickers(c: ViewCtx, s: BoardSession, isSnoozable: boolean, isTyping: boolean) {
  const { Box, Button } = c.E
  const open = c.edit.picking?.id === s.id ? c.edit.picking.kind : null
  if (open === 'snooze' && isSnoozable || open === 'theme' && !isTyping) {
    return (
      <Box flexShrink={0} flexDirection="row" columnGap={1}>
        {open === 'snooze' ? snoozeSelect(c, s) : themeSelect(c, s)}
        <Button key={`cancel-pick-${s.id}`} plain dimColor onPress={() => c.onCancelPick()}>Cancel</Button>
      </Box>
    )
  }
  if (!isSnoozable && isTyping) return null
  return (
    <Box flexShrink={0} flexDirection="row" columnGap={1} display="none" hover={{ display: 'flex' }}>
      {isSnoozable && markDoneButton(c, s)}
      {isSnoozable && <Button key={`pick-snooze-${s.id}`} plain dimColor onPress={() => c.onStartPick(s, 'snooze')}>Snooze</Button>}
      {!isTyping && <Button key={`pick-theme-${s.id}`} plain dimColor onPress={() => c.onStartPick(s, 'theme')}>Section</Button>}
    </Box>
  )
}

/**
 * One session, Mail-style: dot, icon, then the text column (name and, where there is no gauge, the age; the question,
 * first prompt or wrap-up; folder, where it runs on the terminal, deadline), then the wait gauge on Needs you.
 */
export function row(c: ViewCtx, s: BoardSession, cols: number, o: RowOpts = {}) {
  const { Box, Text, Button } = c.E
  const isNeeds = s.column === 'needs'
  const isGauged = isNeeds && !s.isUnknown
  const age = ageLabel(s.since, c.now, s.column)
  /** Less the dot, the icon, the age (gauge or line 1) and its gap, the `?` and its gap, and the button's inset. */
  const name = truncate(s.name, Math.max(4, cols - (DOT_WIDTH + 1) - (ICON_WIDTH + 1) - (age.length + 1) - (s.isUnknown ? 2 : 0) - 1))
  const owner = projectOf(c, s)
  const project = o.isProjectShown !== false && owner.key !== 'none' ? owner.label : ''
  /** The desktop shows where it runs as the icon; the terminal names it on line 3. */
  const where = c.surface === 'terminal' ? surfaceLabel(s) : null
  const due = o.isDueShown === false ? null : dueLabel(c.dueOf(s), c.now)
  const inset = insetOf(c)
  /** Where there is hover, the pickers show at the end of line 3 on hover; elsewhere on a line of its own, so the name keeps its room. */
  const isSnoozable = !o.isSnoozed && isNeeds
  const isTyping = c.edit.newThemeFor === s.id

  return (
    <Box key={`row-${s.id}`} flexDirection="row" columnGap={1} marginBottom={1}>
      {rowDot(c, s)}
      {rowIcon(c, s)}
      <Box flexDirection="column" flexGrow={1} width={0}>
        <Box flexDirection="row" columnGap={1}>
          <Box flexDirection="row" columnGap={1} flexGrow={1} width={0}>
            <Button key={`open-${s.id}`} plain onPress={() => c.onOpen(s)}>
              {isNeeds ? <Text weight="semibold">{name}</Text> : name}
            </Button>
            {s.isUnknown && <Text dimColor>?</Text>}
          </Box>
          {!isGauged && <Text dimColor>{age}</Text>}
        </Box>
        {s.isUnknown && hasHover(c) && (
          <Box display="none" hover={{ display: 'flex' }} paddingLeft={inset}>
            <Text dimColor>{UNKNOWN_COPY}</Text>
          </Box>
        )}
        {detail(c, s)}
        {(project || where || due || hasHover(c)) && <Box flexDirection="row" columnGap={1}>
          <Box flexDirection="row" columnGap={2} paddingLeft={inset} flexGrow={1} width={0}>
            {project && folderLabel(c, s, project)}
            {where && <Text dimColor wrap="truncate-end">{where}</Text>}
            {due && (due.isSoon
              ? <Text color="error" wrap="truncate-end">{due.text}</Text>
              : <Text dimColor wrap="truncate-end">{due.text}</Text>)}
          </Box>
          {hasHover(c) && hoverPickers(c, s, isSnoozable, isTyping)}
        </Box>}
        {isSnoozable && !hasHover(c) && line(c, markDoneButton(c, s))}
        {isSnoozable && !hasHover(c) && line(c, snoozeSelect(c, s))}
        {isTyping ? newThemeInput(c, s) : !hasHover(c) && line(c, themeSelect(c, s))}
        {o.isSnoozed && (
          <Box flexDirection="row">
            <Button key={`unsnooze-${s.id}`} plain dimColor onPress={() => c.onUnsnooze(s)}>Unsnooze</Button>
          </Box>
        )}
      </Box>
      {isGauged && gauge(c, s, cols)}
    </Box>
  )
}

/** The tab strip's and section bands' fill: a light grey wash that reads on light and dark. */
export const STRIP_FILL = 'rgba(127, 127, 127, 0.12)'

/**
 * A section's header line, on a grey band at the left edge: a button with `▾ ` (open) or `▸ ` (folded) and the
 * label at semibold, then the section's row count dim; `extra` (the due tag and deadline controls) sits at the right.
 */
function sectionHeader(c: ViewCtx, foldKey: string, label: string, count: number, extra?: unknown) {
  const { Box, Button, Text } = c.E
  const isFolded = c.isFolded(foldKey)
  return (
    <Box key={`section-${foldKey}`} flexDirection="row" columnGap={2} alignItems="center" marginBottom={1}
      backgroundColor={c.surface === 'terminal' ? undefined : STRIP_FILL}>
      <Box flexDirection="row" columnGap={1} alignItems="center" flexGrow={1} width={0}>
        <Button key={`fold-${foldKey}`} plain label={`${label}, ${count}, ${isFolded ? 'folded' : 'open'}`}
          onPress={() => c.onToggleFold(foldKey)}>
          <Text dimColor>{isFolded ? '▸ ' : '▾ '}</Text>
          <Text weight="semibold" wrap="truncate-end">{label}</Text>
        </Button>
        <Text dimColor>{String(count)}</Text>
      </Box>
      {extra}
    </Box>
  )
}

/** Folder and section names that say the same thing: `photo-app` and `Photo app`. */
const sameName = (a: string, b: string): boolean => a.toLowerCase().replace(/[^a-z0-9]/g, '') === b.toLowerCase().replace(/[^a-z0-9]/g, '')

/** Set deadline, or Clear deadline when one is set: revealed on hover where there is hover. */
function deadlineButton(c: ViewCtx, theme: string, scope: string, due: string | undefined) {
  const { Box, Button } = c.E
  const isHidden = hasHover(c)
  return (
    <Box flexShrink={0} display={isHidden ? 'none' : 'flex'} hover={isHidden ? { display: 'flex' } : undefined}>
      {due
        ? <Button key={`clear-deadline:${scope}:${theme}`} plain dimColor onPress={() => c.onClearDeadline(theme)}>Clear deadline</Button>
        : <Button key={`set-deadline:${scope}:${theme}`} plain dimColor onPress={() => c.onEditDeadline(theme, scope)}>Set deadline</Button>}
    </Box>
  )
}

const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const WEEKDAYS = ['S', 'M', 'T', 'W', 'T', 'F', 'S']
/** Wide enough for a two-digit day button and its gap, so the weeks line up. */
const DAY_WIDTH = 5

/**
 * A month of day buttons, Sunday first: pressing a day saves it. Every day is a plain button, so the weeks keep
 * one height: today bold and underlined, the days of the months around it dim, past days dim text that can't be
 * picked, and a blank line between weeks. Amber and red stay for Needs you and due soon.
 */
function calendar(c: ViewCtx) {
  const { Box, Text, Button } = c.E
  const today = localDay(c.now)
  const month = c.edit.month ?? today.slice(0, 7)
  const cell = (child: unknown, key?: string) => <Box key={key} width={DAY_WIDTH} flexShrink={0} justifyContent="center">{child}</Box>
  const day = (iso: string) => {
    const label = String(+iso.slice(8))
    if (iso < today) return cell(<Text dimColor>{label}</Text>, `past-${iso}`)
    return cell(
      <Button key={`day-${iso}`} plain dimColor={iso.slice(0, 7) !== month} onPress={() => c.onSaveDeadline(iso)}>
        {iso === today ? <Text weight="bold" underline>{label}</Text> : label}
      </Button>,
    )
  }
  return (
    <Box flexDirection="column" width={DAY_WIDTH * 7}>
      <Box flexDirection="row" alignItems="center" marginBottom={1}>
        <Box flexGrow={1}><Text weight="semibold">{`${MONTH_NAMES[+month.slice(5, 7) - 1]} ${month.slice(0, 4)}`}</Text></Box>
        <Box flexDirection="row" columnGap={2}>
          <Button key="month-prev" plain onPress={() => c.onShowMonth(shiftMonth(month, -1))}>‹</Button>
          <Button key="month-next" plain onPress={() => c.onShowMonth(shiftMonth(month, 1))}>›</Button>
        </Box>
      </Box>
      <Box key="calendar-weeks" flexDirection="column" rowGap={1}>
        <Box flexDirection="row">{WEEKDAYS.map(w => cell(<Text dimColor>{w}</Text>))}</Box>
        {monthGrid(month).map(week => <Box flexDirection="row">{week.map(day)}</Box>)}
      </Box>
    </Box>
  )
}

/** The deadline editor in place of the button: the calendar, then a typed date with Save and Cancel, and the error under them. */
function deadlineEditor(c: ViewCtx) {
  const { Box, Input, Button, Text } = c.E
  return (
    <Box flexDirection="column" marginTop={1} marginBottom={1}>
      {calendar(c)}
      <Box flexDirection="row" columnGap={1} alignItems="center" marginTop={1}>
        <Input key="deadline-input" placeholder="or type Dec 20" value={c.edit.deadlineText} autoFocus
          onInput={(v: string) => c.onDeadlineText(v)} onSubmit={(v: string) => c.onSaveDeadline(v)} />
        <Button key="deadline-save" onPress={() => c.onSaveDeadline(c.edit.deadlineText)}>Save</Button>
        <Button key="deadline-cancel" plain dimColor onPress={() => c.onCancelDeadline()}>Cancel</Button>
      </Box>
      {c.edit.isDeadlineInvalid && <Text>{DEADLINE_ERROR}</Text>}
    </Box>
  )
}

/** A theme's header: the band, with its deadline tag (red when due soon) and deadline controls at the right. */
function themeHeader(c: ViewCtx, key: string, label: string, scope: string, count: number) {
  const { Box, Text } = c.E
  const isSorted = key !== UNSORTED_KEY
  const due = isSorted ? c.themeDueOf(label) : undefined
  const tag = dueLabel(due, c.now)
  const isEditing = isSorted && c.edit.deadline?.theme === label && c.edit.deadline.scope === scope
  const extra = [
    tag && (tag.isSoon ? <Text color="error">{tag.text}</Text> : <Text dimColor>{tag.text}</Text>),
    isSorted && !isEditing && deadlineButton(c, label, scope, due),
  ]
  return (
    <Box key={`group-${scope}-${key}`} flexDirection="column">
      {sectionHeader(c, `${scope}-${key}`, label, count, extra)}
      {isEditing && deadlineEditor(c)}
    </Box>
  )
}

const UNSORTED_KEY = 'unsorted'

/**
 * The rows of `column` among `pool`: under Status a flat list in `sortRows` order; under Project or Theme one
 * banded, foldable header per group, in the order `groupSessions` gives the whole pool, so groups line up across columns.
 * `scope` tells apart labels drawn more than once in one pane (a column, or Done's Today and Earlier).
 */
export function groupedRows(c: ViewCtx, pool: BoardSession[], column: Column, cols: number, scope: string = column) {
  const { Box } = c.E
  const by = c.prefs.grouping
  if (by === 'status') {
    return sortRows(pool.filter(s => s.column === column), c.dueOf, c.now, c.prefs.sortBy).map(s => row(c, s, cols))
  }
  const groups = groupSessions(pool, by, {
    project: s => projectOf(c, s),
    theme: s => {
      const t = by === 'theme' ? c.themeOf(s) : undefined
      return t ? { key: `t:${t}`, label: t, due: c.dueOf(s) }
        : { key: UNSORTED_KEY, label: NOT_SORTED, due: by === 'theme' ? undefined : c.dueOf(s) }
    },
  }, c.now, c.prefs.sortBy)
  return groups.filter(g => g.rows[column].length > 0).map(g => {
    const rows = g.rows[column]
    const foldKey = `${scope}-${g.key}`
    return (
      <Box flexDirection="column">
        {by === 'theme' ? themeHeader(c, g.key, g.label, scope, rows.length) : sectionHeader(c, foldKey, g.label, rows.length)}
        {!c.isFolded(foldKey) && rows.map(s => row(c, s, cols, by === 'theme'
          ? { isDueShown: false, isProjectShown: !sameName(projectOf(c, s).label, g.label) }
          : { isProjectShown: false }))}
      </Box>
    )
  })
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
  return c.snapshot.error ? <Box marginBottom={1} paddingLeft={insetOf(c)}><Text>{c.snapshot.error}</Text></Box> : null
}

/** Dim footers: desktop history missing; on a surface without hover, the unknown-status copy. */
export function footers(c: ViewCtx) {
  const { Box, Text } = c.E
  const isUnknown = !hasHover(c) && c.snapshot.sessions.some(s => s.isUnknown)
  const isHistoryMissing = c.snapshot.appSource === 'unavailable'
  if (!isUnknown && !isHistoryMissing && !c.isDemo) return null
  return (
    <Box flexDirection="column" marginTop={1} paddingLeft={insetOf(c)}>
      {c.isDemo && <Text dimColor>{DEMO_LINE}</Text>}
      {isUnknown && <Text dimColor>? {UNKNOWN_COPY}</Text>}
      {isHistoryMissing && <Text dimColor>{HISTORY_COPY}</Text>}
    </Box>
  )
}
