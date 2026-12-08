import { type ViewCtx, countOf } from './row'

/** The minimized widget: counts only, readable at a glance. */
export function widgetView(c: ViewCtx) {
  const { Text } = c.E
  return <Text wrap="truncate-end">{`${countOf(c.snapshot, 'needs')} need you, ${countOf(c.snapshot, 'working')} working`}</Text>
}
