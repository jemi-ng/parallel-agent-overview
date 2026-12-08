import { groupSessions, projectFor, sortRows } from '../core/group'
import type { BoardSession, Column } from '../core/types'
import { BUTTON_INSET, EMPTY_COPY, type ViewCtx, countOf, errorLine, footers, header, row } from './row'

export type InboxOpts = {
  isDoneOpen: boolean
  isSnoozedOpen: boolean
  onToggleDone: () => void
  onToggleSnoozed: () => void
  onOpenBoard: () => void
  onToggleNotify: () => Promise<void> | void
  onToggleGrouping: () => Promise<void> | void
  onClearDone: () => Promise<void> | void
}

/** The dock: Needs you and Working expanded, Done collapsed until pressed, snoozed sessions last. */
export function inboxView(c: ViewCtx, o: InboxOpts) {
  const { Box, Text, Button } = c.E
  /** Done's header is a plain Button, which the desktop insets; line the text headers up with it. */
  const inset = c.surface === 'desktop' ? BUTTON_INSET : 0
  const isByProject = c.prefs.grouping === 'project'
  const project = (s: BoardSession) => c.snapshot.projects[s.id] ?? projectFor(s.cwd, null)

  const rowsOf = (column: Column) => {
    const sessions = c.snapshot.sessions.filter(s => s.column === column)
    if (!isByProject) return sortRows(sessions, c.dueOf, c.now).map(s => row(c, s, c.cols))
    const groups = groupSessions(sessions, 'project', {
      project,
      theme: s => ({ key: '', label: '', due: c.dueOf(s) }),
    }, c.now)
    return groups.map(g => (
      <Box key={`group-${column}-${g.key}`} flexDirection="column">
        <Box paddingLeft={inset}><Text dimColor>{g.label}</Text></Box>
        {g.rows[column].map(s => row(c, s, c.cols, { isProjectShown: false }))}
      </Box>
    ))
  }
  const doneCount = countOf(c.snapshot, 'done')

  return (
    <Box flexDirection="column">
      <Box flexDirection="row" flexWrap="wrap" justifyContent="flex-end" columnGap={2} marginBottom={1}>
        <Button key="toggle-notify" plain dimColor onPress={o.onToggleNotify}>
          {c.prefs.notify ? 'Notifications on' : 'Notifications off'}
        </Button>
        <Button key="toggle-grouping" plain dimColor onPress={o.onToggleGrouping}>
          {isByProject ? 'Group by status' : 'Group by project'}
        </Button>
        <Button key="open-board" onPress={o.onOpenBoard}>Open board</Button>
      </Box>
      {errorLine(c)}
      {c.isEmpty ? <Text dimColor>{EMPTY_COPY}</Text> : (
        <Box flexDirection="column">
          <Box marginBottom={1} paddingLeft={inset}><Text color="warning">{header('needs', countOf(c.snapshot, 'needs'))}</Text></Box>
          {rowsOf('needs')}
          <Box marginBottom={1} paddingLeft={inset}><Text>{header('working', countOf(c.snapshot, 'working'))}</Text></Box>
          {rowsOf('working')}
          <Box flexDirection="row" columnGap={2} marginBottom={1}>
            <Button key="toggle-done" plain onPress={o.onToggleDone}>{header('done', doneCount)}</Button>
            {doneCount > 0 && <Button key="clear-done" plain dimColor onPress={o.onClearDone}>Clear done</Button>}
          </Box>
          {o.isDoneOpen ? rowsOf('done') : null}
          {c.snoozed.length > 0 && (
            <Box marginBottom={1}>
              <Button key="toggle-snoozed" plain dimColor onPress={o.onToggleSnoozed}>{`Snoozed (${c.snoozed.length})`}</Button>
            </Box>
          )}
          {o.isSnoozedOpen ? sortRows(c.snoozed, c.dueOf, c.now).map(s => row(c, s, c.cols, { isSnoozed: true })) : null}
        </Box>
      )}
      {footers(c)}
    </Box>
  )
}
