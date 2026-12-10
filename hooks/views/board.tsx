import type { Column } from '../core/types'
import { clearDoneButton, moreButton, settingsPanel, snoozedList, type InboxOpts } from './inbox'
import { EMPTY_COPY, insetOf, type ViewCtx, countOf, errorLine, footers, groupedRows, headingParts, pulse } from './row'

const COLUMNS: Column[] = ['needs', 'working', 'done']
const GAP = 2

/** Equal thirds: weighting by column starved Done, usually the longest, while Needs you sat mostly empty. */
const colWidth = (c: ViewCtx) => Math.max(8, Math.floor((c.cols - 2 * GAP) / 3))

/** The full board: three equal columns headed like the tabs (⋯ at the right of Done's), the settings panel above them when open, rows grouped by the current grouping. */
export function boardView(c: ViewCtx, o: InboxOpts) {
  const { Box, Text } = c.E
  const heading = (column: Column) => (
    <Box flexDirection="row" columnGap={1} alignItems="center" marginBottom={1}>
      {column === 'working' && countOf(c.snapshot, 'working') > 0 && pulse(c)}
      <Text weight="semibold">{headingParts(c, column)}</Text>
      {column === 'done' && <Box flexGrow={1} />}
      {column === 'done' && moreButton(c, o)}
    </Box>
  )
  return (
    <Box flexDirection="column">
      {c.isEmpty && (
        <Box flexDirection="row" justifyContent="flex-end" alignItems="center" marginBottom={1}>
          {moreButton(c, o)}
        </Box>
      )}
      {o.isSettingsOpen && settingsPanel(c, o)}
      {errorLine(c)}
      {c.isEmpty ? <Box paddingLeft={insetOf(c)}><Text dimColor>{EMPTY_COPY}</Text></Box> : (
        <Box flexDirection="row" columnGap={GAP}>
          {COLUMNS.map(column => (
            <Box key={`board-col-${column}`} flexDirection="column" flexGrow={1} width={0}>
              {heading(column)}
              {groupedRows(c, c.snapshot.sessions, column, colWidth(c))}
              {column === 'needs' && snoozedList(c, o, colWidth(c))}
              {column === 'done' && countOf(c.snapshot, 'done') > 0 && clearDoneButton(c, o)}
            </Box>
          ))}
        </Box>
      )}
      {footers(c)}
    </Box>
  )
}
