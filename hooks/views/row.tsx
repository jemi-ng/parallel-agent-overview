import { dueLabel, stateLabel, truncate, waitingText } from '../core/format'
import type { BoardSession, Column, Snapshot } from '../core/types'

export const UNKNOWN_COPY = 'Status unknown: this session started before Agent Inbox was running.'
export const HISTORY_COPY = 'Desktop history unavailable: showing running sessions only.'
export const EMPTY_COPY = 'No sessions running. Start one and it shows up here.'

/** No theme key holds a soft amber; the terminal draws no alpha, so it keeps the amber text alone. */
const QUESTION_TINT = 'rgba(217, 119, 6, 0.14)'

/** What every view draws with: the surface's elements and the snapshot's context. */
export type ViewCtx = {
  E: any
  surface: string
  now: number
  cols: number
  snapshot: Snapshot
  dueOf: (s: BoardSession) => string | undefined
  onOpen: (s: BoardSession) => void
}

export const countOf = (snap: Snapshot, column: Column): number =>
  snap.sessions.filter(s => s.column === column).length

export const header = (column: Column, n: number): string =>
  `${column === 'needs' ? 'Needs you' : column === 'working' ? 'Working' : 'Done'} (${n})`

/** One session: name and state, project and deadline, and for Needs you the quoted question. */
export function row(c: ViewCtx, s: BoardSession, cols: number, isProjectShown = true) {
  const { Box, Text, Button } = c.E
  const state = stateLabel(s, c.now)
  const name = truncate(s.name, Math.max(4, cols - state.length - 1 - (s.isUnknown ? 2 : 0)))
  const project = isProjectShown ? c.snapshot.projects[s.id]?.label ?? '' : ''
  const due = dueLabel(c.dueOf(s), c.now)
  const question = waitingText(s)
  const tint = c.surface === 'terminal' ? undefined : QUESTION_TINT
  /** A plain Button insets its text on the desktop; line up the lines beneath with it. */
  const inset = c.surface === 'desktop' ? 1 : 0

  return (
    <Box key={`row-${s.id}`} flexDirection="column" marginBottom={1}>
      <Box flexDirection="row" columnGap={1}>
        <Button key={`open-${s.id}`} plain onPress={() => c.onOpen(s)}>
          {name} <Text dimColor>{state}</Text>
        </Button>
        {s.isUnknown && <Text dimColor>?</Text>}
      </Box>
      {s.isUnknown && c.surface === 'desktop' && (
        <Box display="none" hover={{ display: 'flex' }}>
          <Text dimColor>{UNKNOWN_COPY}</Text>
        </Box>
      )}
      {(project || due) && <Box flexDirection="row" columnGap={2} paddingLeft={inset}>
        {project && <Text dimColor wrap="truncate-end">{project}</Text>}
        {due && (due.isSoon
          ? <Text color="error" wrap="truncate-end">{due.text}</Text>
          : <Text dimColor wrap="truncate-end">{due.text}</Text>)}
      </Box>}
      {question && (
        <Box marginLeft={inset} backgroundColor={tint} paddingX={tint ? 1 : 0}>
          <Text color="warning" weight="semibold" wrap="truncate-end">{question}</Text>
        </Box>
      )}
    </Box>
  )
}

/** The refresh error above the rows, or nothing. */
export function errorLine(c: ViewCtx) {
  const { Box, Text } = c.E
  return c.snapshot.error ? <Box marginBottom={1}><Text>{c.snapshot.error}</Text></Box> : null
}

/** Dim footers: desktop history missing; on a surface without hover, the unknown-status copy. */
export function footers(c: ViewCtx) {
  const { Box, Text } = c.E
  const isUnknown = c.surface !== 'desktop' && c.snapshot.sessions.some(s => s.isUnknown)
  const isHistoryMissing = c.snapshot.appSource === 'unavailable'
  if (!isUnknown && !isHistoryMissing) return null
  return (
    <Box flexDirection="column" marginTop={1}>
      {isUnknown && <Text dimColor>? {UNKNOWN_COPY}</Text>}
      {isHistoryMissing && <Text dimColor>{HISTORY_COPY}</Text>}
    </Box>
  )
}
