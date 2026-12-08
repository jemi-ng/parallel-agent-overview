import { dueLabel } from '../core/format'
import { groupSessions, projectFor, type Group } from '../core/group'
import type { Column } from '../core/types'
import { EMPTY_COPY, type ViewCtx, countOf, errorLine, footers, header, row } from './row'

const COLUMNS: Column[] = ['needs', 'working', 'done']
/** Needs you widest, Done narrowest. */
const WEIGHT: Record<Column, number> = { needs: 3, working: 2, done: 1 }
const GAP = 2
const LANE_WORD: Record<Column, string> = { needs: 'need you', working: 'working', done: 'done' }

export type BoardOpts = {
  /** Group keys whose default (expanded when something needs you) the person flipped. */
  toggled: ReadonlySet<string>
  onToggleGroup: (key: string) => void
}

const colWidth = (c: ViewCtx, column: Column) => Math.max(8, Math.floor(((c.cols - 2 * GAP) * WEIGHT[column]) / 6))

/** Three weighted columns; one swimlane per project, collapsed when nothing in it needs you. */
export function boardView(c: ViewCtx, o: BoardOpts) {
  const { Box, Text, Button } = c.E
  const groups = groupSessions(c.snapshot.sessions, 'project', {
    project: s => c.snapshot.projects[s.id] ?? projectFor(s.cwd, null),
    theme: s => ({ key: '', label: '', due: c.dueOf(s) }),
  }, c.now)

  const columns = (cell: (column: Column) => unknown) => (
    <Box flexDirection="row" columnGap={GAP}>
      {COLUMNS.map(column => (
        <Box flexDirection="column" flexGrow={WEIGHT[column]} width={0}>{cell(column)}</Box>
      ))}
    </Box>
  )

  const lane = (g: Group) => {
    const count = COLUMNS.reduce((n, column) => n + g.rows[column].length, 0)
    const isOpen = (g.rows.needs.length > 0) !== o.toggled.has(g.key)
    const due = dueLabel(g.due, c.now)
    return (
      <Box flexDirection="column" marginBottom={1}>
        <Box flexDirection="row" columnGap={2} marginBottom={isOpen ? 1 : 0}>
          <Button key={`group-${g.key}`} plain onPress={() => o.onToggleGroup(g.key)}>{`${g.label} (${count})`}</Button>
          {due && (due.isSoon ? <Text color="error">{due.text}</Text> : <Text dimColor>{due.text}</Text>)}
        </Box>
        {isOpen
          ? columns(column => g.rows[column].map(s => row(c, s, colWidth(c, column), false)))
          : columns(column => g.rows[column].length > 0
            ? <Text dimColor>{`${g.rows[column].length} ${LANE_WORD[column]}`}</Text>
            : null)}
      </Box>
    )
  }

  return (
    <Box flexDirection="column">
      {errorLine(c)}
      {c.snapshot.sessions.length === 0 ? <Text dimColor>{EMPTY_COPY}</Text> : (
        <Box flexDirection="column">
          <Box flexDirection="column" marginBottom={1}>
            {columns(column => column === 'needs'
              ? <Text color="warning">{header(column, countOf(c.snapshot, column))}</Text>
              : <Text>{header(column, countOf(c.snapshot, column))}</Text>)}
          </Box>
          {groups.map(lane)}
        </Box>
      )}
      {footers(c)}
    </Box>
  )
}
