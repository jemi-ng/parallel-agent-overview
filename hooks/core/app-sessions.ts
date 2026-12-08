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
    ...(wrapUp !== '' ? { summary: wrapUp } : {}),
  }
}

/** Running sessions gain `localId` and the app title; recent app-only sessions are added as Needs you or Done. Live data keeps its column. */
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
      ...(a.summary !== undefined ? { summary: a.summary } : {}),
    })
  }
  return out
}
