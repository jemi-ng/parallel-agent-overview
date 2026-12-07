// THROWAWAY spike module (Task 1). Replaced by the real module after the spikes.
import type { Register } from 'claude-code'

const PANE = 'inbox-spike'

export const register: Register = on => {
  let other: string | undefined

  on('session.start', async ($, e, next) => {
    const id = await $.session.id()
    await $.store.set(`spike:${id}`, {
      at: Date.now(),
      surface: e.surface,
      isInteractive: e.isInteractive,
    })
    const keys = (await $.store.keys()).filter(k => k.startsWith('spike:'))
    $.ui.status(String(keys.length))
    await $.command.register({
      name: 'inbox-spike',
      description: 'Spike: open a pane with jump-link candidates',
    })
    return next(e)
  })

  on('session.state', async ($, e, next) => {
    $.ui.status(e.status + (e.waitingFor ? ' ' + e.waitingFor : ''))
    return next(e)
  })

  on('command.run', { command: 'inbox-spike' }, async $ => {
    const mine = await $.session.id()
    const run = await $.process.run(['claude', 'agents', '--json'])
    try {
      const list = JSON.parse(run.stdout) as { sessionId?: string }[]
      other = list.map(a => a.sessionId).find(s => s && s !== mine)
    } catch {
      other = undefined
    }
    await $.ui.open({ id: PANE, title: 'Inbox spike' })
    return { text: 'Inbox spike pane opened.' }
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Text, Link } = $.ui.resolve(e)
    if (!other) {
      return <Text>No other live session found.</Text>
    }
    return (
      <Box flexDirection="column">
        <Link href={`claude://resume?session=${other}`}>resume?session=</Link>
        <Link href={`claude://session/${other}`}>session/</Link>
        <Link href={`claude://code/session/${other}`}>code/session/</Link>
      </Box>
    )
  })
}
