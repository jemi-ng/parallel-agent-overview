import { dueOfFor } from './core/deadlines'
import { buildStatus, shouldWrite, statusBody } from './core/inbox-status'
import type { Snapshot } from './core/types'
import { readPrefs, readThemeState } from './store'

/** Where apps outside Claude (the Claude Usage Bar menu bar app) read the inbox. */
export const STATUS_REL = '.claude/agent-inbox/status.json'

export type StatusWrite = { body: string | null; at: number }

/**
 * Write the inbox status when it changed or the heartbeat is due. It goes to a temp file first and is
 * renamed into place, because `$.fs.write` is not one step and a reader could find it part written.
 */
export async function writeStatus($: any, snapshot: Snapshot, now: number, last: StatusWrite): Promise<void> {
  const home = await $.env.get('HOME')
  if (typeof home !== 'string' || home === '') return
  const themes = await readThemeState($)
  const status = buildStatus(snapshot, await readPrefs($), dueOfFor(themes, snapshot.projects), now)
  const body = statusBody(status)
  if (!shouldWrite(last.body, last.at, body, now)) return
  const path = `${home}/${STATUS_REL}`
  await $.fs.write(`${path}.tmp`, JSON.stringify(status))
  await $.fs.rename(`${path}.tmp`, path)
  last.body = body
  last.at = now
}
