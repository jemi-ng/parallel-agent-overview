import { sortRows } from '../core/group'
import type { Column } from '../core/types'
import { EMPTY_COPY, type ViewCtx, countOf, errorLine, footers, header, row } from './row'

export type InboxOpts = {
  isDoneOpen: boolean
  onToggleDone: () => void
  onOpenBoard: () => void
}

/** The dock: Needs you and Working expanded, Done collapsed until pressed. */
export function inboxView(c: ViewCtx, o: InboxOpts) {
  const { Box, Text, Button } = c.E
  /** Done's header is a plain Button, which the desktop insets; line the text headers up with it. */
  const inset = c.surface === 'desktop' ? 1 : 0
  const rowsOf = (column: Column) =>
    sortRows(c.snapshot.sessions.filter(s => s.column === column), c.dueOf, c.now).map(s => row(c, s, c.cols))

  return (
    <Box flexDirection="column">
      <Box flexDirection="row" justifyContent="flex-end" marginBottom={1}>
        <Button key="open-board" onPress={o.onOpenBoard}>Open board</Button>
      </Box>
      {errorLine(c)}
      {c.snapshot.sessions.length === 0 ? <Text dimColor>{EMPTY_COPY}</Text> : (
        <Box flexDirection="column">
          <Box marginBottom={1} paddingLeft={inset}><Text color="warning">{header('needs', countOf(c.snapshot, 'needs'))}</Text></Box>
          {rowsOf('needs')}
          <Box marginBottom={1} paddingLeft={inset}><Text>{header('working', countOf(c.snapshot, 'working'))}</Text></Box>
          {rowsOf('working')}
          <Box marginBottom={1}>
            <Button key="toggle-done" plain onPress={o.onToggleDone}>{header('done', countOf(c.snapshot, 'done'))}</Button>
          </Box>
          {o.isDoneOpen ? rowsOf('done') : null}
        </Box>
      )}
      {footers(c)}
    </Box>
  )
}
