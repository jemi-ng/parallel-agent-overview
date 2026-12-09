import { type ViewCtx, countOf } from './row'

/** The minimized widget: counts only, readable at a glance. */
export function widgetView(c: ViewCtx, onOpen: () => void | Promise<void>) {
  const { Button } = c.E
  return (
    <Button key="widget-open" plain onPress={onOpen}>
      {`${countOf(c.snapshot, 'needs')} need you, ${countOf(c.snapshot, 'working')} working`}
    </Button>
  )
}
