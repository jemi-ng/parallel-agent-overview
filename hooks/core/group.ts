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

export type SortBy = 'deadline' | 'waiting'

type DueOf = (s: BoardSession) => string | undefined

const COLUMN_RANK: Record<Column, number> = { needs: 0, working: 1, done: 2 }

/**
 * Done rows newest first (what just finished); Needs you and Working oldest first (longest waiting or running).
 * Mixed columns (the snoozed list) compare by column first, so the order stays consistent.
 */
const bySince = (a: BoardSession, b: BoardSession): number => {
  if (a.column !== b.column) return COLUMN_RANK[a.column] - COLUMN_RANK[b.column]
  return a.column === 'done' ? b.since - a.since : a.since - b.since
}

const byDue = (dueOf: DueOf) => (a: BoardSession, b: BoardSession): number => {
  const da = dueMs(dueOf(a))
  const db = dueMs(dueOf(b))
  return da === db ? 0 : da < db ? -1 : 1
}

/**
 * Deadline: soonest deadline first, no deadline last, then by `since`.
 * Waiting: by `since` alone, ties by deadline. Either way Done is newest first.
 */
export function sortRows(
  rows: BoardSession[],
  dueOf: DueOf,
  _now: number,
  by: SortBy = 'deadline',
): BoardSession[] {
  const due = byDue(dueOf)
  return [...rows].sort((a, b) => by === 'waiting' ? bySince(a, b) || due(a, b) : due(a, b) || bySince(a, b))
}

/**
 * Where a group ranks under Waiting time, as [tier, key], smaller first: its longest Needs-you wait; else, with
 * nothing waiting, its longest-running Working row; else its most recently finished Done row.
 */
const waitRank = (g: Group): [number, number] => {
  if (g.rows.needs.length) return [0, Math.min(...g.rows.needs.map(s => s.since))]
  if (g.rows.working.length) return [1, Math.min(...g.rows.working.map(s => s.since))]
  return [2, -Math.max(...g.rows.done.map(s => s.since))]
}

export function groupSessions(
  sessions: BoardSession[],
  by: Grouping,
  lookup: Lookup,
  now: number,
  sortBy: SortBy = 'deadline',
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
    for (const c of ['needs', 'working', 'done'] as Column[]) g.rows[c] = sortRows(g.rows[c], dueOf, now, sortBy)
  }

  return [...groups.values()].sort((a, b) => {
    if (sortBy === 'waiting') {
      const [ta, ka] = waitRank(a)
      const [tb, kb] = waitRank(b)
      if (ta !== tb) return ta - tb
      if (ka !== kb) return ka < kb ? -1 : 1
    }
    const da = dueMs(a.due)
    const db = dueMs(b.due)
    if (da !== db) return da < db ? -1 : 1
    const n = b.rows.needs.length - a.rows.needs.length
    return n !== 0 ? n : a.label.localeCompare(b.label)
  })
}
