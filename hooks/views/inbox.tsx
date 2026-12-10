import type { BoardSession, Column } from '../core/types'
import { sortRows } from '../core/group'
import { dueLabel } from '../core/format'
import {
  insetOf, EMPTY_COPY, type ViewCtx, countOf, errorLine, footers, groupedRows, headingParts, midnightOf, row,
} from './row'

import type { Grouping } from '../core/group'

export type { Grouping }

export type InboxOpts = {
  tab: Column
  isSettingsOpen: boolean
  isSnoozedOpen: boolean
  onTab: (tab: Column) => void
  onToggleSettings: () => void
  onToggleSnoozed: () => void
  onToggleNotify: () => Promise<void> | void
  onToggleAutoOpen: () => Promise<void> | void
  onGroupBy: (grouping: Grouping) => Promise<void> | void
  /** Flips `sortBy` between `'deadline'` and `'waiting'`. */
  onToggleSort: () => Promise<void> | void
  onClearDone: () => Promise<void> | void
  onRethemeAll: () => Promise<void> | void
}

const TABS: readonly Column[] = ['needs', 'working', 'done']

const GROUP_OPTIONS: readonly { value: Grouping; label: string }[] = [
  { value: 'status', label: 'Status' },
  { value: 'theme', label: 'Section' },
  { value: 'project', label: 'Folder' },
]

/** Behind the tab strip: a neutral fill. The terminal draws no alpha, so there the selected tab's chrome alone marks it. */
const STRIP_FILL = 'rgba(127, 127, 127, 0.12)'

/** The plain one-glyph ⋯ that opens and closes the settings panel. */
export function moreButton(c: ViewCtx, o: InboxOpts) {
  const { Button } = c.E
  return <Button key="toggle-settings" plain onPress={o.onToggleSettings}>⋯</Button>
}

/**
 * A setting across the panel's width: its label (and a dim hint under it) takes the room left over, cut with … when
 * narrow, and `On` in green or `Off` dimmed sits at the right edge. A Button takes no layout, so the label and the
 * state are two Buttons doing the same thing; `key` is the state's, the label's is `<key>-label`.
 */
export function switchLine(c: ViewCtx, key: string, label: string, isOn: boolean, onPress: () => unknown, hint?: string) {
  const { Box, Button, Text } = c.E
  const spoken = `${label}, ${isOn ? 'on' : 'off'}`
  return (
    <Box flexDirection="row" columnGap={2} alignItems="flex-start">
      <Box flexDirection="column" flexGrow={1} width={0}>
        <Button key={`${key}-label`} plain label={spoken} onPress={onPress}>
          <Text wrap="truncate-end">{label}</Text>
        </Button>
        {hint && <Box paddingLeft={insetOf(c)}><Text dimColor wrap="truncate-end">{hint}</Text></Box>}
      </Box>
      <Button key={key} plain label={spoken} onPress={onPress}>
        {isOn ? <Text color="success">On</Text> : <Text dimColor>Off</Text>}
      </Button>
    </Box>
  )
}

/** Group by: the label at the left, a segmented strip at the right edge (the picked grouping filled, the others plain). */
function groupBy(c: ViewCtx, o: InboxOpts) {
  const { Box, Button, Text } = c.E
  return (
    <Box flexDirection="row" columnGap={2} alignItems="center">
      <Box paddingLeft={insetOf(c)} flexGrow={1} width={0}><Text dimColor wrap="truncate-end">Group by</Text></Box>
      <Box flexDirection="row" columnGap={1} alignItems="center" flexShrink={0} paddingRight={insetOf(c)}
        backgroundColor={c.surface === 'terminal' ? undefined : STRIP_FILL}>
        {GROUP_OPTIONS.map(({ value, label }) => value === c.prefs.grouping
          ? <Button key={`group-${value}`} variant="secondary" onPress={() => o.onGroupBy(value)}>{label}</Button>
          : <Button key={`group-${value}`} plain onPress={() => o.onGroupBy(value)}>{label}</Button>)}
      </Box>
    </Box>
  )
}

/** The panel behind ⋯, on the dock and the board: one setting per line in a rounded border. */
export function settingsPanel(c: ViewCtx, o: InboxOpts) {
  const { Box, Button } = c.E
  return (
    <Box flexDirection="column" borderStyle="round" paddingX={1} rowGap={1} marginBottom={1}>
      {switchLine(c, 'toggle-sort', 'Sort by waiting time', c.prefs.sortBy === 'waiting', o.onToggleSort, 'Off sorts by deadline')}
      {groupBy(c, o)}
      {switchLine(c, 'toggle-notify', 'Notify when a session needs you', c.prefs.notify, o.onToggleNotify)}
      {switchLine(c, 'toggle-auto-open', 'Open in every chat', c.prefs.autoOpen, o.onToggleAutoOpen)}
      {c.prefs.grouping === 'theme' && (
        <Button key="retheme-all" plain onPress={o.onRethemeAll}>Re-sort all sections</Button>
      )}
    </Box>
  )
}

/** The dock's top row: three Buttons in a filled strip (the selected one filled, the rest plain), then ⋯ at the right. */
function topRow(c: ViewCtx, o: InboxOpts) {
  const { Box, Button } = c.E
  return (
    <Box flexDirection="row" alignItems="center" columnGap={1} marginBottom={1}>
      {!c.isEmpty && (
        <Box flexDirection="row" flexWrap="wrap" columnGap={1} alignItems="center"
          backgroundColor={c.surface === 'terminal' ? undefined : STRIP_FILL}>
          {TABS.map(column => column === o.tab
            ? <Button key={`tab-${column}`} variant="secondary" onPress={() => o.onTab(column)}>{headingParts(c, column)}</Button>
            : <Button key={`tab-${column}`} plain onPress={() => o.onTab(column)}>{headingParts(c, column)}</Button>)}
        </Box>
      )}
      <Box flexGrow={1} />
      {moreButton(c, o)}
    </Box>
  )
}

function quiet(c: ViewCtx, text: string) {
  const { Box, Text } = c.E
  return <Box marginBottom={1} paddingLeft={insetOf(c)}><Text dimColor>{text}</Text></Box>
}

/** The `N snoozed` toggle and, when open, the snoozed rows. */
export function snoozedList(c: ViewCtx, o: InboxOpts, cols: number) {
  const { Box, Button } = c.E
  return [
    c.snoozed.length > 0 && (
      <Box marginBottom={1}>
        <Button key="toggle-snoozed" plain dimColor onPress={o.onToggleSnoozed}>{`${c.snoozed.length} snoozed`}</Button>
      </Box>
    ),
    o.isSnoozedOpen && sortRows(c.snoozed, c.dueOf, c.now, c.prefs.sortBy).map((s: BoardSession) => row(c, s, cols, { isSnoozed: true })),
  ]
}

export function clearDoneButton(c: ViewCtx, o: InboxOpts) {
  const { Box, Button } = c.E
  return (
    <Box>
      <Button key="clear-done" plain dimColor onPress={o.onClearDone}>Clear done</Button>
    </Box>
  )
}

/** The soonest section deadline among the visible sessions' sections, or null when none has one. */
export function nextDeadline(c: ViewCtx): { label: string; text: string; isSoon: boolean } | null {
  let best: { label: string; due: string } | null = null
  for (const name of new Set(c.snapshot.sessions.map(s => c.themeOf(s)))) {
    const due = name ? c.themeDueOf(name) : undefined
    if (name && due && dueLabel(due, c.now) && (!best || due < best.due)) best = { label: name, due }
  }
  const tag = best && dueLabel(best.due, c.now)
  return best && tag ? { label: best.label, text: tag.text, isSoon: tag.isSoon } : null
}

function needsTab(c: ViewCtx, o: InboxOpts) {
  const { Box, Button, Text } = c.E
  const needs = c.snapshot.sessions.filter(s => s.column === 'needs')
  const working = countOf(c.snapshot, 'working')
  const next = nextDeadline(c)
  return [
    needs.length > 0 ? groupedRows(c, needs, 'needs', c.cols) : [
      <Box key="needs-empty" flexDirection="column" marginBottom={1} paddingLeft={insetOf(c)}>
        <Text weight="semibold">Nothing needs you right now</Text>
        {working > 0 && <Text dimColor>{`${working} working`}</Text>}
        {next && (
          <Box flexDirection="row">
            <Text dimColor>{`Next deadline: ${next.label}, `}</Text>
            {next.isSoon ? <Text color="error">{next.text}</Text> : <Text dimColor>{next.text}</Text>}
          </Box>
        )}
      </Box>,
      working > 0 && (
        <Box marginBottom={1}>
          <Button key="show-working" plain onPress={() => o.onTab('working')}>Show working</Button>
        </Box>
      ),
    ],
    snoozedList(c, o, c.cols),
  ]
}

function workingTab(c: ViewCtx) {
  const working = c.snapshot.sessions.filter(s => s.column === 'working')
  return working.length > 0 ? groupedRows(c, working, 'working', c.cols) : quiet(c, 'Nothing is running.')
}

/** Rows under dim Today and Earlier labels, split at local midnight; Clear done at the bottom. */
function doneTab(c: ViewCtx, o: InboxOpts) {
  const { Box, Text } = c.E
  const done = c.snapshot.sessions.filter(s => s.column === 'done')
  if (done.length === 0) return quiet(c, 'Nothing finished yet.')
  const midnight = midnightOf(c.now)
  const part = (label: string, pool: BoardSession[]) => pool.length > 0 && (
    <Box flexDirection="column">
      <Box marginBottom={1} paddingLeft={insetOf(c)}><Text dimColor>{label}</Text></Box>
      {groupedRows(c, pool, 'done', c.cols, label.toLowerCase())}
    </Box>
  )
  return [
    part('Today', done.filter(s => s.since >= midnight)),
    part('Earlier', done.filter(s => s.since < midnight)),
    clearDoneButton(c, o),
  ]
}

/** The dock: the tabs and ⋯, the settings panel when open, then the picked tab's rows. */
export function inboxView(c: ViewCtx, o: InboxOpts) {
  const { Box, Text } = c.E
  return (
    <Box flexDirection="column">
      {topRow(c, o)}
      {o.isSettingsOpen && settingsPanel(c, o)}
      {errorLine(c)}
      {c.isEmpty ? <Box paddingLeft={insetOf(c)}><Text dimColor>{EMPTY_COPY}</Text></Box> : (
        <Box flexDirection="column">
          {o.tab === 'needs' ? needsTab(c, o) : o.tab === 'working' ? workingTab(c) : doneTab(c, o)}
        </Box>
      )}
      {footers(c)}
    </Box>
  )
}
