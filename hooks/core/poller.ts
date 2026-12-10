import type { AgentEntry, BoardSession, Snapshot } from './types'

export const LEASE_MS = 25_000
export const REFRESH_ERROR = "Couldn't refresh sessions. Retrying."

/**
 * The poller's code generation. Bump it when the leader's work changes (as when themes, sidebar groups, review marks, then the status file arrived),
 * so an open chat still running older code hands the lease to one that has reloaded.
 */
export const LEASE_CODE = 8

export type Lease = { owner: string; until: number; code?: number }

/** May `me` take or renew the lease right now? A leader on older code gives way at once. */
export function canLead(lease: Lease | undefined, me: string, now: number): boolean {
  if (!lease || typeof lease !== 'object') return true
  if ((lease.code ?? 1) < LEASE_CODE) return true
  return lease.owner === me || !(lease.until >= now)
}

/** Sessions newly in Needs you since `prev` (all of them when there is no `prev`). */
export function needsTransitions(prev: Snapshot | null, next: Snapshot): BoardSession[] {
  const before = new Set((prev?.sessions ?? []).filter(s => s.column === 'needs').map(s => s.id))
  return next.sessions.filter(s => s.column === 'needs' && !before.has(s.id))
}

const isStr = (v: unknown): v is string => typeof v === 'string' && v !== ''

/** Parse `claude agents --json` output; malformed entries are skipped, not fatal. Throws on non-JSON or a non-array. */
export function parseAgents(stdout: string): AgentEntry[] {
  const raw: unknown = JSON.parse(stdout)
  if (!Array.isArray(raw)) throw new Error('not a list')
  const out: AgentEntry[] = []
  for (const e of raw) {
    if (!e || typeof e !== 'object') continue
    const o = e as Record<string, unknown>
    if (!isStr(o.sessionId) || !isStr(o.cwd) || typeof o.startedAt !== 'number') continue
    if (o.kind !== 'interactive' && o.kind !== 'background') continue
    out.push({
      sessionId: o.sessionId,
      cwd: o.cwd,
      kind: o.kind,
      startedAt: o.startedAt,
      name: typeof o.name === 'string' && o.name ? o.name : o.sessionId.slice(0, 8),
      ...(typeof o.pid === 'number' ? { pid: o.pid } : {}),
      ...(o.status === 'busy' || o.status === 'idle' ? { status: o.status } : {}),
      ...(typeof o.state === 'string' ? { state: o.state } : {}),
    })
  }
  return out
}
