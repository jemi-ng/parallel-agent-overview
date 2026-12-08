import { parsePrefs, prunePrefs, type Prefs } from './core/prefs'
import { dueDate, parseThemeDue, parseThemeEntry, type ThemeDue, type ThemeEntry } from './core/themes'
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

export const THEME_DUE_PREFIX = 'themeDue:'

export type ThemeState = {
  /** Each session's theme, by session id. */
  themes: Record<string, ThemeEntry>
  /** Each theme's deadline entry, by theme name. */
  dues: Record<string, ThemeDue>
}

/** Every `theme:<sessionId>` and `themeDue:<theme>` entry, malformed ones skipped. */
export async function readThemeState($: any): Promise<ThemeState> {
  const out: ThemeState = { themes: {}, dues: {} }
  for (const key of (await $.store.keys()) as string[]) {
    if (key.startsWith(THEME_PREFIX)) {
      const e = parseThemeEntry(await $.store.get(key))
      if (e) out.themes[key.slice(THEME_PREFIX.length)] = e
    } else if (key.startsWith(THEME_DUE_PREFIX)) {
      const d = parseThemeDue(await $.store.get(key))
      if (d) out.dues[key.slice(THEME_DUE_PREFIX.length)] = d
    }
  }
  return out
}

/** A session's deadline is its theme's: by session id, sessions without one left out. */
export function duesOf(state: ThemeState): Record<string, string> {
  const out: Record<string, string> = {}
  for (const [id, e] of Object.entries(state.themes)) {
    const due = dueDate(state.dues[e.theme])
    if (due) out[id] = due
  }
  return out
}

/** Deadlines by session id, resolved through each session's theme. */
export async function readDues($: any): Promise<Record<string, string>> {
  return duesOf(await readThemeState($))
}

const PREFS_TRIES = 5

/** The shared prefs, defaults filled in. */
export async function readPrefs($: any): Promise<Prefs> {
  return parsePrefs(await $.store.get(PREFS_KEY))
}

/**
 * Change the shared prefs with a versioned read-modify-write, retried when another pane wrote between,
 * and prune entries of sessions gone from the snapshot. Writes nothing when nothing changed.
 * Answers the prefs as they stand afterwards.
 */
export async function updatePrefs($: any, now: number, change: (p: Prefs) => Prefs): Promise<Prefs> {
  for (let i = 0; i < PREFS_TRIES; i++) {
    const held = (await $.store.get(PREFS_KEY, { isVersioned: true })) as { value: unknown; version: number }
    const snap = await readSnapshot($)
    let next = change(parsePrefs(held.value))
    if (snap) next = prunePrefs(next, snap.sessions, now)
    if (JSON.stringify(next) === JSON.stringify(held.value)) return next
    const res = await $.store.set(PREFS_KEY, next, { ifVersion: held.version })
    if (res?.isSet) return next
  }
  throw new Error('prefs: too many concurrent writers')
}
