import type { On } from 'claude-code'
import type { SessionRecord } from './core/types'
import { readRecords, writeRecord } from './store'

const DETAIL_MAX = 200
const PROMPT_MAX = 500
const SURFACES = ['terminal', 'desktop', 'vscode', 'mobile'] as const

const cut = (s: string, max: number): string => (s.length > max ? s.slice(0, max) : s)

/** One line saying what an unfinished tool call is waiting on. */
function describeCall(e: any): string {
  if (e.tool === 'AskUserQuestion') {
    const q = e.questions?.[0]?.question
    if (typeof q === 'string' && q) return q
  }
  const arg = e.command ?? e.file_path ?? e.path ?? e.url ?? e.pattern
  return typeof arg === 'string' && arg ? `${e.tool}: ${arg}` : String(e.tool)
}

type Ctx = {
  rec?: SessionRecord
  /** In-flight tool calls by tool_use_id, oldest first (a Map keeps insertion order). */
  inFlight: Map<string, string>
}

async function current($: any, ctx: Ctx): Promise<SessionRecord> {
  if (ctx.rec) return ctx.rec
  const now = Number(await $.clock.now())
  ctx.rec = { sessionId: await $.session.id(), status: 'idle', surface: null, stateSince: now, updatedAt: now }
  return ctx.rec
}

async function save($: any, ctx: Ctx, change: (r: SessionRecord) => void): Promise<void> {
  try {
    const r = await current($, ctx)
    change(r)
    if (r.surface === null) {
      // Desktop sessions start with surface null; clients attach later.
      try {
        const found = (await $.session.surfaces())[0]
        if ((SURFACES as readonly string[]).includes(found)) r.surface = found
      } catch { /* keep null */ }
    }
    r.updatedAt = Number(await $.clock.now())
    await writeRecord($, r)
  } catch { /* reporting must never break the session */ }
}

/** A resumed session reuses its id: keep the first prompt its old record has. */
async function priorFirstPrompt($: any, ctx: Ctx): Promise<string | undefined> {
  try {
    const id = (await current($, ctx)).sessionId
    return (await readRecords($))[id]?.firstPrompt
  } catch { return undefined }
}

/** Writes this session's state into the shared store on every event; no timers. */
export function registerReporter(on: On): void {
  const ctx: Ctx = { inFlight: new Map() }
  const inFlight = ctx.inFlight

  const pendingDetail = (): string | undefined => {
    let last: string | undefined
    for (const d of inFlight.values()) last = d
    return last === undefined ? undefined : cut(last, DETAIL_MAX)
  }

  on('session.start', async ($, e, next) => {
    inFlight.clear()
    ctx.rec = undefined
    const prior = await priorFirstPrompt($, ctx)
    await save($, ctx, r => {
      if (prior !== undefined) r.firstPrompt = prior
      r.surface = (SURFACES as readonly string[]).includes(e.surface as string) ? (e.surface as SessionRecord['surface']) : null })
    return next(e)
  })

  on('tool.call', async ($, e, next) => {
    inFlight.set(e.tool_use_id, describeCall(e))
    const out = await next(e)
    if ((out as any)?.deny) inFlight.delete(e.tool_use_id)
    return out
  })

  on('tool.run', async ($, e, next) => {
    try { return await next(e) } finally { inFlight.delete(e.tool_use_id) }
  })

  on('session.state', async ($, e, next) => {
    const now = Number(await $.clock.now())
    await save($, ctx, r => {
      if (r.status !== e.status) { r.status = e.status; r.stateSince = now }
      if (e.status === 'waiting') {
        r.waitingFor = e.waitingFor
        const d = pendingDetail()
        if (d !== undefined) r.waitingDetail = d; else delete r.waitingDetail
      } else {
        delete r.waitingFor
        delete r.waitingDetail
      }
    })
    return next(e)
  })

  on('turn.complete', async ($, e, next) => {
    if (!(e as any).agentId) inFlight.clear()
    const now = Number(await $.clock.now())
    await save($, ctx, r => { if (!(e as any).agentId) r.lastTurnCompletedAt = now })
    return next(e)
  })

  on('prompt.submit', async ($, e, next) => {
    const r = await current($, ctx)
    if (r.firstPrompt === undefined && !e.isMeta && e.text) {
      await save($, ctx, x => { x.firstPrompt = cut(e.text, PROMPT_MAX) })
    }
    return next(e)
  })
}
