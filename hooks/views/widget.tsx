import { ageLabel, waitTone } from '../core/format'
import { type ViewCtx, countOf } from './row'

/** The minimized widget: one plain Button, an amber dot and the need count, the longest wait, else what is working. */
export function widgetView(c: ViewCtx, onOpen: () => void | Promise<void>) {
  const { Button, Text } = c.E
  const needs = countOf(c.snapshot, 'needs')
  const working = countOf(c.snapshot, 'working')
  const longest = Math.min(...c.snapshot.sessions.filter(s => s.column === 'needs').map(s => s.since))
  return (
    <Button key="widget-open" plain onPress={onOpen}>
      {needs > 0 ? [
        <Text key="need" color="warning">{`● ${needs} need you`}</Text>,
        <Text key="longest" dimColor>{', longest '}</Text>,
        <Text key="age" color={waitTone(longest, c.now)}>{ageLabel(longest, c.now, 'needs')}</Text>,
      ] : working > 0
        ? <Text dimColor>{`${working} working`}</Text>
        : <Text dimColor>Nothing running</Text>}
    </Button>
  )
}
