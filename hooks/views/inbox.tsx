import type { BoardSession, Column } from '../core/types'
import { sortRows } from '../core/group'
import {
  EMPTY_COPY, type ViewCtx, countOf, errorLine, footers, groupedRows, headingParts, midnightOf, pulse, row,
} from './row'

import type { Grouping, SortBy } from '../core/group'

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
  onSortBy: (sortBy: SortBy) => Promise<void> | void
  onClearDone: () => Promise<void> | void
  onRethemeAll: () => Promise<void> | void
}

const TABS: readonly Column[] = ['needs', 'working', 'done']

const GROUP_OPTIONS: readonly { value: Grouping; label: string }[] = [
  { value: 'status', label: 'Status' },
  { value: 'theme', label: 'Section' },
  { value: 'project', label: 'Folder' },
]

const SORT_OPTIONS: readonly { value: SortBy; label: string }[] = [
  { value: 'deadline', label: 'Deadline' },
  { value: 'waiting', label: 'Waiting time' },
]

/** Behind the tab strip: a neutral fill. The terminal draws no alpha, so there the selected tab's chrome alone marks it. */
const STRIP_FILL = 'rgba(127, 127, 127, 0.12)'

/** Bell and settings, right-aligned; the pane's title bar names the pane and its expand button opens the board. */
export function header(c: ViewCtx, o: InboxOpts) {
  const { Box, Button } = c.E
  return (
    <Box flexDirection="row" justifyContent="flex-end" alignItems="center" marginBottom={1}>
      <Box flexDirection="row" columnGap={1} alignItems="center">
        <Button key="toggle-notify" plain onPress={o.onToggleNotify}>{c.prefs.notify ? '🔔' : '🔕'}</Button>
        <Button key="toggle-settings" plain onPress={o.onToggleSettings}>⚙</Button>
      </Box>
    </Box>
  )
}

export function settings(c: ViewCtx, o: InboxOpts) {
  const { Box, Select, Button } = c.E
  return (
    <Box flexDirection="row" flexWrap="wrap" columnGap={2} alignItems="center" marginBottom={1}>
      <Select key="group-by" label="Group by" options={GROUP_OPTIONS} value={c.prefs.grouping}
        onSelect={(v: string) => o.onGroupBy(GROUP_OPTIONS.find(g => g.value === v)?.value ?? 'status')} />
      <Select key="sort-by" label="Sort by" options={SORT_OPTIONS} value={c.prefs.sortBy}
        onSelect={(v: string) => o.onSortBy(SORT_OPTIONS.find(x => x.value === v)?.value ?? 'deadline')} />
      {c.prefs.grouping === 'theme' && (
        <Button key="retheme-all" plain dimColor onPress={o.onRethemeAll}>Re-sort all</Button>
      )}
      <Button key="toggle-auto-open" plain dimColor onPress={o.onToggleAutoOpen}>
        {`Open in every chat: ${c.prefs.autoOpen ? 'on' : 'off'}`}
      </Button>
    </Box>
  )
}

/** Three Buttons in a filled strip; the selected one is the filled native button, the rest plain. */
function tabs(c: ViewCtx, o: InboxOpts) {
  const { Box, Button } = c.E
  return (
    <Box flexDirection="row" flexWrap="wrap" columnGap={1} alignItems="center" marginBottom={1}
      backgroundColor={c.surface === 'terminal' ? undefined : STRIP_FILL}>
      {TABS.map(column => {
        const label = headingParts(c, column)
        const button = column === o.tab
          ? <Button key={`tab-${column}`} variant="secondary" onPress={() => o.onTab(column)}>{label}</Button>
          : <Button key={`tab-${column}`} plain onPress={() => o.onTab(column)}>{label}</Button>
        return column === 'working' && countOf(c.snapshot, 'working') > 0
          ? <Box flexDirection="row" columnGap={1} alignItems="center">{pulse(c)}{button}</Box>
          : button
      })}
    </Box>
  )
}

function quiet(c: ViewCtx, text: string) {
  const { Box, Text } = c.E
  return <Box marginBottom={1}><Text dimColor>{text}</Text></Box>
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

function needsTab(c: ViewCtx, o: InboxOpts) {
  const { Box, Button } = c.E
  const needs = c.snapshot.sessions.filter(s => s.column === 'needs')
  return [
    needs.length > 0 ? groupedRows(c, needs, 'needs', c.cols) : [
      quiet(c, 'Nothing needs you.'),
      countOf(c.snapshot, 'working') > 0 && (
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
      <Box marginBottom={1}><Text dimColor>{label}</Text></Box>
      {groupedRows(c, pool, 'done', c.cols, label.toLowerCase())}
    </Box>
  )
  return [
    part('Today', done.filter(s => s.since >= midnight)),
    part('Earlier', done.filter(s => s.since < midnight)),
    clearDoneButton(c, o),
  ]
}

/** The dock: header, optional settings row, the status tabs and the picked tab's rows. */
export function inboxView(c: ViewCtx, o: InboxOpts) {
  const { Box, Text } = c.E
  return (
    <Box flexDirection="column">
      {header(c, o)}
      {o.isSettingsOpen && settings(c, o)}
      {errorLine(c)}
      {c.isEmpty ? <Text dimColor>{EMPTY_COPY}</Text> : (
        <Box flexDirection="column">
          {tabs(c, o)}
          {o.tab === 'needs' ? needsTab(c, o) : o.tab === 'working' ? workingTab(c) : doneTab(c, o)}
        </Box>
      )}
      {footers(c)}
    </Box>
  )
}
