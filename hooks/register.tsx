// THROWAWAY spike module (Task 1). Replaced by the real module after the spikes.
import type { EngineInterface, Register } from 'claude-code'

const PANE = 'inbox-spike'

const FRESH_MS = 10 * 60 * 1000
const FINISHED = ['done', 'finished', 'completed', 'failed', 'stopped', 'exited']

type Agent = { sessionId?: string; name?: string; state?: string; status?: string }

// Count `spike:` keys whose `at` is recent, so stale keys from earlier runs drop out.
async function liveCount($: EngineInterface): Promise<number> {
  const now = Date.now()
  let n = 0
  for (const k of await $.store.keys()) {
    if (!k.startsWith('spike:')) continue
    const v = (await $.store.get(k)) as { at?: number } | undefined
    if (v && typeof v.at === 'number' && now - v.at < FRESH_MS) n++
  }
  return n
}

export const register: Register = on => {
  let other: { id: string; name: string } | undefined

  on('session.start', async ($, e, next) => {
    const id = await $.session.id()
    await $.store.set(`spike:${id}`, {
      at: Date.now(),
      surface: e.surface,
      isInteractive: e.isInteractive,
    })
    $.ui.status(`${await liveCount($)} sessions`)
    await $.command.register({
      name: 'inbox-spike',
      description: 'Spike: open a pane with jump-link candidates',
    })
    return next(e)
  })

  on('session.state', async ($, e, next) => {
    const id = await $.session.id()
    const key = `spike:${id}`
    const mine = (await $.store.get(key)) as Record<string, unknown> | undefined
    await $.store.set(key, { ...mine, at: Date.now() })
    const n = await liveCount($)
    $.ui.status(
      `${n} sessions \u00b7 ${e.status}${e.waitingFor ? ' ' + e.waitingFor : ''}`,
    )
    return next(e)
  })

  on('command.run', { command: 'inbox-spike' }, async $ => {
    const mine = await $.session.id()
    const run = await $.process.run(['claude', 'agents', '--json'])
    try {
      const list = JSON.parse(run.stdout) as Agent[]
      const found = list.find(
        a =>
          a.sessionId &&
          a.sessionId !== mine &&
          !FINISHED.includes(String(a.state ?? a.status).toLowerCase()),
      )
      other = found?.sessionId
        ? { id: found.sessionId, name: found.name ?? '(unnamed)' }
        : undefined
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
        <Text>{other.name}</Text>
        <Text dimColor>{other.id}</Text>
        <Link href={`claude://resume?session=${other.id}`}>resume?session=</Link>
        <Link href={`claude://session/${other.id}`}>session/</Link>
        <Link href={`claude://code/session/${other.id}`}>code/session/</Link>
      </Box>
    )
  })
}
