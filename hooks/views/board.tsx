import type { Column } from '../core/types'
import { EMPTY_COPY, type ViewCtx, countOf, errorLine, footers, groupedRows, headingParts, pulse } from './row'

const COLUMNS: Column[] = ['needs', 'working', 'done']
/** Needs you widest, Done narrowest. */
const WEIGHT: Record<Column, number> = { needs: 3, working: 2, done: 1 }
const GAP = 2

const colWidth = (c: ViewCtx, column: Column) => Math.max(8, Math.floor(((c.cols - 2 * GAP) * WEIGHT[column]) / 6))

/** The full board: three weighted columns headed like the tabs, rows grouped by the current grouping. */
export function boardView(c: ViewCtx) {
  const { Box, Text } = c.E
  const heading = (column: Column) => (
    <Box flexDirection="row" columnGap={1} alignItems="center" marginBottom={1}>
      {column === 'working' && countOf(c.snapshot, 'working') > 0 && pulse(c)}
      <Text weight="semibold">{headingParts(c, column)}</Text>
    </Box>
  )
  return (
    <Box flexDirection="column">
      {errorLine(c)}
      {c.isEmpty ? <Text dimColor>{EMPTY_COPY}</Text> : (
        <Box flexDirection="row" columnGap={GAP}>
          {COLUMNS.map(column => (
            <Box flexDirection="column" flexGrow={WEIGHT[column]} width={0}>
              {heading(column)}
              {groupedRows(c, c.snapshot.sessions, column, colWidth(c, column))}
            </Box>
          ))}
        </Box>
      )}
      {footers(c)}
    </Box>
  )
}
