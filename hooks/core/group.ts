import type { BoardSession, Column } from './types'

export type Grouping = 'status' | 'theme' | 'project'

export type Group = {
  key: string
  label: string
  due?: string
  rows: Record<Column, BoardSession[]>
}

type Ident = { key: string; label: string }
type Lookup = {
  project: (s: BoardSession) => Ident
  theme: (s: BoardSession) => Ident & { due?: string }
}

const basename = (p: string): string => p.replace(/\/+$/, '').split('/').pop() || p

/** macOS per-user temp folders and /tmp: throwaway runs, not projects. */
const TEMP = /^(?:\/private)?(?:\/var\/folders\/[^/]+\/[^/]+\/T|\/tmp)(?:\/|$)/

/** A home folder itself (macOS, Linux, root): where a session runs when no project was picked. */
const HOME_DIR = /^(?:\/Users\/[^/]+|\/home\/[^/]+|\/root)\/?$/

export function projectFor(cwd: string, repoRoot: string | null): Ident {
  if (cwd.includes('/Claude/scratch-workspaces/') || TEMP.test(cwd)) return { key: 'none', label: 'No folder' }
  const root = repoRoot ?? cwd
  if (HOME_DIR.test(root)) return { key: 'none', label: 'No folder' }
  return { key: root, label: basename(root) }
}

/** ISO date (YYYY-MM-DD) as epoch ms, or Infinity when absent/invalid. */
const dueMs = (d: string | undefined): number => {
  if (!d) return Infinity
  const t = Date.parse(d)
  return Number.isNaN(t) ? Infinity : t
}

/** Soonest deadline first, no deadline last, then oldest `since` first. */
export function sortRows(
  rows: BoardSession[],
  dueOf: (s: BoardSession) => string | undefined,
  _now: number,
): BoardSession[] {
  return [...rows].sort((a, b) => {
    const da = dueMs(dueOf(a))
    const db = dueMs(dueOf(b))
    if (da !== db) return da < db ? -1 : 1
    return a.since - b.since
  })
}

export function groupSessions(
  sessions: BoardSession[],
  by: Grouping,
  lookup: Lookup,
  now: number,
): Group[] {
  const dueOf = (s: BoardSession) => lookup.theme(s).due
  const empty = (): Record<Column, BoardSession[]> => ({ needs: [], working: [], done: [] })
  const groups = new Map<string, Group>()

  for (const s of sessions) {
    const id: Ident =
      by === 'status' ? { key: 'all', label: 'All' } : by === 'theme' ? lookup.theme(s) : lookup.project(s)
    let g = groups.get(id.key)
    if (!g) groups.set(id.key, (g = { key: id.key, label: id.label, rows: empty() }))
    g.rows[s.column].push(s)
    const d = dueOf(s)
    if (d && dueMs(d) < dueMs(g.due)) g.due = d
  }

  for (const g of groups.values()) {
    for (const c of ['needs', 'working', 'done'] as Column[]) g.rows[c] = sortRows(g.rows[c], dueOf, now)
  }

  return [...groups.values()].sort((a, b) => {
    const da = dueMs(a.due)
    const db = dueMs(b.due)
    if (da !== db) return da < db ? -1 : 1
    const n = b.rows.needs.length - a.rows.needs.length
    return n !== 0 ? n : a.label.localeCompare(b.label)
  })
}
