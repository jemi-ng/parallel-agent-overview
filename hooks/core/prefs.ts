import type { Grouping, SortBy } from './group'
import type { BoardSession, Column } from './types'

/** A snooze ends at `until`, or for `'change'` once the session leaves `column`. */
export type Snooze = { until: number | 'change'; column: Column }

/** The person's choices, shared by every pane through `$.store`. */
export type Prefs = {
  notify: boolean
  /** Open the inbox as a small widget whenever a chat starts. */
  autoOpen: boolean
  grouping: Grouping
  /** Rows and groups: soonest deadline first, or longest waiting first. */
  sortBy: SortBy
  snoozed: Record<string, Snooze>
  /** When Clear done was pressed, per session id. */
  clearedDone: Record<string, number>
  /** When you marked a session done, per session id: a reply finished after it needs you again. */
  markedDone: Record<string, number>
  /** When the inbox started asking you to mark replies done; replies before it count as done. Unset until then. */
  reviewFrom?: number
}

export const DEFAULT_PREFS: Prefs = { notify: true, autoOpen: true, grouping: 'status', sortBy: 'deadline', snoozed: {}, clearedDone: {}, markedDone: {} }

export const SNOOZE_30_MIN = 30 * 60_000
export const SNOOZE_2_H = 2 * 60 * 60_000

const COLUMNS: readonly Column[] = ['needs', 'working', 'done']
const GROUPINGS: readonly Grouping[] = ['status', 'theme', 'project']
const SORTS: readonly SortBy[] = ['deadline', 'waiting']
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)

/** Whatever the store holds, as Prefs: missing or malformed parts take their defaults. */
export function parsePrefs(v: unknown): Prefs {
  const o = isObj(v) ? v : {}
  const snoozed: Prefs['snoozed'] = {}
  if (isObj(o.snoozed)) {
    for (const [id, z] of Object.entries(o.snoozed)) {
      if (!isObj(z) || !COLUMNS.includes(z.column as Column)) continue
      if (z.until !== 'change' && typeof z.until !== 'number') continue
      snoozed[id] = { until: z.until, column: z.column as Column }
    }
  }
  const clearedDone = times(o.clearedDone)
  const markedDone = times(o.markedDone)
  return {
    notify: o.notify !== false,
    autoOpen: o.autoOpen !== false,
    grouping: GROUPINGS.includes(o.grouping as Grouping) ? (o.grouping as Grouping) : 'status',
    sortBy: SORTS.includes(o.sortBy as SortBy) ? (o.sortBy as SortBy) : 'deadline',
    snoozed,
    clearedDone,
    markedDone,
    ...(typeof o.reviewFrom === 'number' ? { reviewFrom: o.reviewFrom } : {}),
  }
}

/** The numeric entries of a per-session time map. */
function times(v: unknown): Record<string, number> {
  const out: Record<string, number> = {}
  if (isObj(v)) for (const [id, t] of Object.entries(v)) if (typeof t === 'number') out[id] = t
  return out
}

/** Mark the session done now: it leaves Needs you until it changes state again. */
export const markDone = (s: BoardSession) => (p: Prefs, now: number): Prefs =>
  ({ ...p, markedDone: { ...p.markedDone, [s.id]: now } })

/** Start asking for review from now, the first time; replies already finished count as done. */
export const startReview = (p: Prefs, now: number): Prefs => p.reviewFrom === undefined ? { ...p, reviewFrom: now } : p

/**
 * Your view of each session's column: a reply finished since `reviewFrom` and not marked done needs you,
 * and a Needs you row you marked done is Done until its state changes (a newer `since`).
 */
export function reviewColumns(sessions: BoardSession[], prefs: Prefs): BoardSession[] {
  return sessions.map(s => {
    const marked = prefs.markedDone[s.id]
    const isMarked = marked !== undefined && s.since <= marked
    if (s.column === 'needs' && isMarked) return { ...s, column: 'done' as const }
    if (s.column === 'done' && !isMarked && prefs.reviewFrom !== undefined && s.since > prefs.reviewFrom) {
      return { ...s, column: 'needs' as const }
    }
    return s
  })
}

const isSnoozeOn = (z: Snooze | undefined, s: BoardSession, now: number): boolean =>
  !!z && (z.until === 'change' ? s.column === z.column : now < z.until)

export const isSnoozed = (s: BoardSession, prefs: Prefs, now: number): boolean =>
  isSnoozeOn(prefs.snoozed[s.id], s, now)

const isCleared = (s: BoardSession, prefs: Prefs): boolean => {
  const at = prefs.clearedDone[s.id]
  return s.column === 'done' && at !== undefined && s.since <= at
}

/** What the board shows, and what waits in the snoozed list. Cleared Done rows are in neither. */
export function applyPrefs(
  sessions: BoardSession[],
  prefs: Prefs,
  now: number,
): { visible: BoardSession[]; snoozed: BoardSession[] } {
  const visible: BoardSession[] = []
  const snoozed: BoardSession[] = []
  for (const s of reviewColumns(sessions, prefs)) {
    if (isSnoozed(s, prefs, now)) snoozed.push(s)
    else if (!isCleared(s, prefs)) visible.push(s)
  }
  return { visible, snoozed }
}

/** The badge's `N need you`: snoozed sessions don't count. */
export const needsCount = (sessions: BoardSession[], prefs: Prefs, now: number): number =>
  reviewColumns(sessions, prefs).filter(s => s.column === 'needs' && !isSnoozed(s, prefs, now)).length

/** Drop entries of sessions gone from `sessions` and snoozes that ended, so a stale one never wakes again. */
export function prunePrefs(prefs: Prefs, sessions: BoardSession[], now: number): Prefs {
  const byId = new Map(reviewColumns(sessions, prefs).map(s => [s.id, s]))
  const snoozed: Prefs['snoozed'] = {}
  for (const [id, z] of Object.entries(prefs.snoozed)) {
    const s = byId.get(id)
    if (s && isSnoozeOn(z, s, now)) snoozed[id] = z
  }
  const kept = (m: Record<string, number>) => Object.fromEntries(Object.entries(m).filter(([id]) => byId.has(id)))
  return { ...prefs, snoozed, clearedDone: kept(prefs.clearedDone), markedDone: kept(prefs.markedDone) }
}

/** Where the session runs, for line 2 of its row; null draws nothing. */
export function surfaceLabel(s: BoardSession): 'desktop' | 'terminal' | 'VS Code' | 'background' | null {
  if (s.kind === 'background') return 'background'
  if (s.surface === 'desktop') return 'desktop'
  if (s.surface === 'terminal') return 'terminal'
  if (s.surface === 'vscode') return 'VS Code'
  return null
}
