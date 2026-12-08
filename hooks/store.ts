import type { SessionRecord, Snapshot } from './core/types'

const PREFIX = 'rec:'

export const recKey = (id: string): string => PREFIX + id

/** Every reporter record in the shared store, keyed by session id. */
export async function readRecords($: any): Promise<Record<string, SessionRecord>> {
  const out: Record<string, SessionRecord> = {}
  const keys: string[] = await $.store.keys()
  for (const key of keys) {
    if (!key.startsWith(PREFIX)) continue
    const value = (await $.store.get(key)) as SessionRecord | undefined
    if (value && typeof value === 'object') out[key.slice(PREFIX.length)] = value
  }
  return out
}

export async function writeRecord($: any, rec: SessionRecord): Promise<void> {
  await $.store.set(recKey(rec.sessionId), rec)
}

export const LEASE_KEY = 'lease'
export const SNAPSHOT_KEY = 'snapshot'
export const PANES_PREFIX = 'panesOpen:'
export const PREFS_KEY = 'prefs'
export const THEME_PREFIX = 'theme:'

/** The leader's last snapshot, or null when none was published yet. */
export async function readSnapshot($: any): Promise<Snapshot | null> {
  const v = (await $.store.get(SNAPSHOT_KEY)) as Snapshot | undefined
  return v && typeof v === 'object' && Array.isArray(v.sessions) ? v : null
}

/** Deadlines by session id, from `theme:<sessionId>` entries (written from Milestone 3 on). */
export async function readDues($: any): Promise<Record<string, string>> {
  const out: Record<string, string> = {}
  for (const key of (await $.store.keys()) as string[]) {
    if (!key.startsWith(THEME_PREFIX)) continue
    const v = (await $.store.get(key)) as { due?: unknown } | undefined
    if (v && typeof v.due === 'string') out[key.slice(THEME_PREFIX.length)] = v.due
  }
  return out
}
