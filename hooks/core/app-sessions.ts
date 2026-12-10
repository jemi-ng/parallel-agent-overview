import type { BoardSession } from './types'

/** One record the desktop app keeps per desktop session (undocumented; parsed defensively). */
export type AppSession = {
  localId: string
  cliSessionId: string
  title: string
  cwd: string
  lastActivityAt: number
  lastTurnEdgeAt?: number
  isArchived: boolean
  needsAction: boolean
  /**
   * The question the latest reply asks you (`postTurnSummary.needs_action`), ≤ 200 chars. Set only when that summary
   * covers the latest reply (`summarizes_uuid` = `lastAssistantUuid`) and no turn is open, so an answered ask never returns.
   */
  ask?: string
  /** The app's one-line wrap-up of the last turn (`turnWrapUp.description`), ≤ 200 chars. */
  summary?: string
}

const SUMMARY_MAX = 200

const WEEK_MS = 7 * 24 * 60 * 60 * 1000

/** Epoch ms from a number or an ISO string; undefined when it is neither. */
function toMs(v: unknown): number | undefined {
  if (typeof v === 'number' && Number.isFinite(v)) return v
  if (typeof v === 'string' && v !== '') {
    const t = Date.parse(v)
    if (Number.isFinite(t)) return t
  }
  return undefined
}

/** Null unless the record has the fields the board needs. */
export function parseAppSession(json: unknown): AppSession | null {
  if (!json || typeof json !== 'object' || Array.isArray(json)) return null
  const o = json as Record<string, unknown>
  if (typeof o.sessionId !== 'string' || !o.sessionId.startsWith('local_')) return null
  if (typeof o.cliSessionId !== 'string' || typeof o.title !== 'string' || typeof o.cwd !== 'string') return null
  const summary = o.postTurnSummary
  const action = summary && typeof summary === 'object' ? (summary as Record<string, unknown>).needs_action : undefined
  const needsAction = (typeof action === 'string' && action !== '')
    || (o.interruptedAwaitingPerson !== null && o.interruptedAwaitingPerson !== undefined)
  const latest = summary && typeof summary === 'object' ? (summary as Record<string, unknown>).summarizes_uuid : undefined
  const isCurrent = typeof latest === 'string' && latest !== '' && latest === o.lastAssistantUuid
    && (o.turnOpenAt === null || o.turnOpenAt === undefined)
  const ask = isCurrent && typeof action === 'string' ? [...action.trim()].slice(0, SUMMARY_MAX).join('') : ''
  const edge = toMs(o.lastTurnEdgeAt)
  const wrap = o.turnWrapUp && typeof o.turnWrapUp === 'object' ? (o.turnWrapUp as Record<string, unknown>).description : undefined
  const wrapUp = typeof wrap === 'string' ? [...wrap.trim()].slice(0, SUMMARY_MAX).join('') : ''
  return {
    localId: o.sessionId,
    cliSessionId: o.cliSessionId,
    title: o.title,
    cwd: o.cwd,
    lastActivityAt: toMs(o.lastActivityAt) ?? 0,
    ...(edge !== undefined ? { lastTurnEdgeAt: edge } : {}),
    isArchived: o.isArchived === true,
    needsAction,
    ...(ask !== '' ? { ask } : {}),
    ...(wrapUp !== '' ? { summary: wrapUp } : {}),
  }
}

/** Waiting on your answer to the app's current ask. */
const asking = (ask: string) => ({ waitingFor: 'input needed', waitingDetail: ask })

/**
 * Running sessions gain `localId` and the app title; recent app-only sessions are added as Needs you or Done.
 * Live data keeps its column, except that an idle session whose latest reply asks you something moves to Needs you.
 */
export function mergeAppSessions(board: BoardSession[], app: AppSession[], now: number): BoardSession[] {
  const byCli = new Map(app.map(a => [a.cliSessionId, a]))
  const onBoard = new Set(board.map(s => s.id))
  const out = board.map(s => {
    const a = byCli.get(s.id)
    if (!a) return s
    return {
      ...s,
      localId: a.localId,
      ...(a.title !== '' ? { name: a.title } : {}),
      ...(s.surface === null ? { surface: 'desktop' as const } : {}),
      ...(a.summary !== undefined ? { summary: a.summary } : {}),
      ...(s.column === 'done' && a.ask !== undefined ? { column: 'needs' as const, isUnknown: false, ...asking(a.ask) } : {}),
    }
  })
  for (const a of app) {
    if (onBoard.has(a.cliSessionId) || a.isArchived || now - a.lastActivityAt > WEEK_MS) continue
    onBoard.add(a.cliSessionId)
    out.push({
      id: a.cliSessionId,
      localId: a.localId,
      name: a.title !== '' ? a.title : a.cwd.split('/').filter(Boolean).pop() ?? a.cliSessionId,
      cwd: a.cwd,
      kind: 'interactive',
      surface: 'desktop',
      column: a.needsAction ? 'needs' : 'done',
      isUnknown: false,
      since: a.lastTurnEdgeAt ?? a.lastActivityAt,
      ...(a.needsAction && a.ask !== undefined ? asking(a.ask) : {}),
      ...(a.summary !== undefined ? { summary: a.summary } : {}),
    })
  }
  return out
}
