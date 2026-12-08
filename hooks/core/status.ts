import type { AgentEntry, BoardSession, Column, SessionRecord } from './types'

/**
 * Decide a session's column from the session list entry and the reporter record.
 * The list wins on whether a session exists (null = gone); the record wins on why
 * it is idle. A record older than the entry's start is stale and ignored.
 */
export function columnFor(
  entry: AgentEntry | undefined,
  record: SessionRecord | undefined,
): { column: Column; isUnknown: boolean } | null {
  if (!entry) return null
  const live = record && record.updatedAt >= entry.startedAt ? record : undefined

  if (live?.status === 'waiting' || entry.state === 'blocked') {
    return { column: 'needs', isUnknown: false }
  }
  if (live?.status === 'busy' || entry.status === 'busy') {
    return { column: 'working', isUnknown: false }
  }
  // Idle. A missing record is only "unknown" where a reporter could have run:
  // background sessions never have one, so their list state is all there is.
  return { column: 'done', isUnknown: !live && entry.kind === 'interactive' }
}

export function mergeSessions(
  list: AgentEntry[],
  records: Record<string, SessionRecord>,
  _now: number,
): BoardSession[] {
  const out: BoardSession[] = []
  for (const entry of list) {
    const record = records[entry.sessionId]
    const placed = columnFor(entry, record)
    if (!placed) continue
    const live = record && record.updatedAt >= entry.startedAt ? record : undefined
    out.push({
      id: entry.sessionId,
      name: entry.name,
      cwd: entry.cwd,
      kind: entry.kind,
      surface: live?.surface ?? null,
      column: placed.column,
      isUnknown: placed.isUnknown,
      waitingFor: live?.status === 'waiting' ? live.waitingFor : undefined,
      waitingDetail: live?.status === 'waiting' ? live.waitingDetail : undefined,
      since: live?.stateSince ?? entry.startedAt,
      firstPrompt: live?.firstPrompt,
    })
  }
  return out
}
