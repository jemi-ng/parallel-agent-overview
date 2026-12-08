import type { SessionRecord } from './core/types'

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
