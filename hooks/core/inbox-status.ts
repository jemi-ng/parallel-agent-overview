import { truncate, waitingText } from './format'
import { sortRows } from './group'
import { openTarget } from './open'
import { applyPrefs, type Prefs } from './prefs'
import type { BoardSession, Snapshot } from './types'

/**
 * What `~/.claude/agent-inbox/status.json` holds: the inbox as the board shows it, for apps outside Claude
 * (the Claude Usage Bar menu bar app). Times are epoch ms; `at` is when the leader wrote it.
 */
export type StatusRow = { id: string; name: string; since: number; project?: string; surface?: string }
export type StatusNeed = StatusRow & { detail?: string; open: { kind: 'url' | 'copy'; value: string } }
export type InboxStatus = { version: 1; at: number; needs: StatusNeed[]; working: StatusRow[]; done: number }

/** Rewrite the file at least this often, so a reader can tell a quiet inbox from a stopped one. */
export const HEARTBEAT_MS = 20_000

const TEXT_MAX = 200

function row(s: BoardSession, projects: Snapshot['projects']): StatusRow {
  const out: StatusRow = { id: s.id, name: truncate(s.name, TEXT_MAX), since: s.since }
  const project = projects[s.id]
  if (project && project.key !== 'none') out.project = project.label
  if (s.surface) out.surface = s.surface
  return out
}

function need(s: BoardSession, projects: Snapshot['projects']): StatusNeed {
  const target = openTarget(s)
  const text = waitingText(s) ?? s.summary
  return {
    ...row(s, projects),
    ...(text ? { detail: truncate(text, TEXT_MAX) } : {}),
    open: target.kind === 'open' ? { kind: 'url', value: target.url } : { kind: 'copy', value: target.text },
  }
}

/** The status the board would show now: snoozed and cleared sessions left out, Needs you in the board's order. */
export function buildStatus(
  snapshot: Snapshot,
  prefs: Prefs,
  dueOf: (s: BoardSession) => string | undefined,
  now: number,
): InboxStatus {
  const { visible } = applyPrefs(snapshot.sessions, prefs, now)
  const of = (c: BoardSession['column']) => visible.filter(s => s.column === c)
  return {
    version: 1,
    at: now,
    needs: sortRows(of('needs'), dueOf, now, prefs.sortBy).map(s => need(s, snapshot.projects)),
    working: sortRows(of('working'), () => undefined, now, 'waiting').map(s => row(s, snapshot.projects)),
    done: of('done').length,
  }
}

/** Everything but the write time, to tell whether anything changed. */
export function statusBody(status: InboxStatus): string {
  const { at: _at, ...rest } = status
  return JSON.stringify(rest)
}

export function shouldWrite(lastBody: string | null, lastAt: number, body: string, now: number): boolean {
  return lastBody === null || body !== lastBody || now - lastAt >= HEARTBEAT_MS
}
