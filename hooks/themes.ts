import { NO_GROUPS, type AppGroups } from './core/app-groups'
import { projectFor } from './core/group'
import {
  MAX_ATTEMPTS, autoDue, buildThemePrompt, isUnthemed, parseThemeDue, parseThemeReply, stripFrontmatter,
  type ThemeAnswer, type ThemeDue, type ThemeEntry,
} from './core/themes'
import type { BoardSession, Snapshot } from './core/types'
import { THEME_DUE_PREFIX, THEME_PREFIX, readThemeState } from './store'

/** At most this many sessions are classified per poll, so a first run over many sessions spreads out. */
const PER_POLL = 5

const RULES_REL = '.claude/skills/agent-inbox-themes/SKILL.md'
const RULES_SHOWN = `~/${RULES_REL}`
const EXAMPLE_REL = 'examples/agent-inbox-themes/SKILL.md'

export const RULES_CREATED = `Created your sorting rules at ${RULES_SHOWN}. Edit it, then press Re-sort all.`
export const RULES_EXIST = `Your theme rules are at ${RULES_SHOWN}.`

/** The rules file's absolute path; `$.fs` does not expand `~`. */
async function rulesPath($: any): Promise<string> {
  const home = await $.env.get('HOME')
  if (typeof home !== 'string' || home === '') throw new Error('no HOME')
  return `${home}/${RULES_REL}`
}

/** The person's theme rules without frontmatter, or null when there is no file (or it can't be read). */
async function readRules($: any): Promise<string | null> {
  try {
    const path = await rulesPath($)
    if (!(await $.fs.exists(path))) return null
    const text = stripFrontmatter(String(await $.fs.read(path)))
    return text || null
  } catch {
    return null
  }
}

/** The model's answer for one session, or null when it failed or could not be parsed. */
async function ask($: any, prompt: string, themes: string[]): Promise<ThemeAnswer | null> {
  try {
    const r = await $.model.complete({ model: 'haiku', prompt })
    if (!r?.isAnswered) return null
    const a = parseThemeReply(String(r.text), themes, '')
    return a.theme || a.isUnclear ? a : null
  } catch {
    return null
  }
}

/** Store an extracted deadline unless one was set or cleared by hand; of two extracted, the sooner stays. */
async function offerDue($: any, theme: string, due: string): Promise<void> {
  const key = THEME_DUE_PREFIX + theme
  const held = (await $.store.get(key, { isVersioned: true })) as { value: unknown; version: number }
  const next = autoDue(parseThemeDue(held.value), due)
  if (next) await $.store.set(key, next, { ifVersion: held.version })
}

async function classifyOne($: any, s: BoardSession, project: string, themes: string[], rules: string | null, today: string) {
  const key = THEME_PREFIX + s.id
  const held = (await $.store.get(key, { isVersioned: true })) as { value: ThemeEntry | undefined; version: number }
  if (held.value && !isUnthemed(held.value)) return
  const prompt = buildThemePrompt({ name: s.name, project, firstPrompt: s.firstPrompt, today }, themes, rules)
  const answer = await ask($, prompt, themes)
  // Too little to go on: its project for good, as asking again would learn nothing new.
  const entry: ThemeEntry = answer?.isUnclear
    ? { theme: project, source: 'fallback', attempts: MAX_ATTEMPTS }
    : answer
      ? { theme: answer.theme, source: 'auto' }
      : { theme: project, source: 'fallback', attempts: (held.value?.attempts ?? 0) + 1 }
  // A write missed means the theme changed meanwhile (a hand-set one): that one stands.
  const res = await $.store.set(key, entry, { ifVersion: held.version })
  if (!res?.isSet) return
  if (entry.source !== 'fallback' && !themes.includes(entry.theme)) themes.push(entry.theme)
  if (answer?.due) await offerDue($, answer.theme, answer.due)
}

/** Where the sidebar group names are kept for the pane's Theme picker. */
export const APP_GROUPS_KEY = 'appGroups'
/** Which app section each listed session is in, by session id, so the pane can offer Follow app section. */
export const APP_SECTION_OF_KEY = 'appSectionOf'

/**
 * Mirror the app's sidebar sections: a chat in one takes it as its theme and follows it, unless a
 * section was picked for it in the inbox. A chat that left every section is sorted again.
 */
async function syncGroups($: any, snapshot: Snapshot, groups: AppGroups): Promise<void> {
  const held = await $.store.get(APP_GROUPS_KEY)
  if (JSON.stringify(held ?? []) !== JSON.stringify(groups.names)) await $.store.set(APP_GROUPS_KEY, groups.names)
  const sectionOf: Record<string, string> = {}
  for (const s of snapshot.sessions) {
    const group = s.localId ? groups.byLocalId[s.localId] : undefined
    if (group) sectionOf[s.id] = group
  }
  const heldOf = await $.store.get(APP_SECTION_OF_KEY)
  if (JSON.stringify(heldOf ?? {}) !== JSON.stringify(sectionOf)) await $.store.set(APP_SECTION_OF_KEY, sectionOf)
  for (const s of snapshot.sessions) {
    const key = THEME_PREFIX + s.id
    const entry = (await $.store.get(key, { isVersioned: true })) as { value: ThemeEntry | undefined; version: number }
    if (entry.value?.source === 'manual') continue
    const group = sectionOf[s.id]
    if (group) {
      if (entry.value?.source === 'group' && entry.value.theme === group) continue
      await $.store.set(key, { theme: group, source: 'group' } satisfies ThemeEntry, { ifVersion: entry.version })
    } else if (entry.value?.source === 'group') {
      await $.store.delete(key)
    }
  }
}

/**
 * Sort sessions into themes, leader only. Chats in a sidebar group take the group; then up to 5
 * unthemed others go to Haiku, offered the group names first. Unthemed: no theme yet, or a fallback
 * tried fewer than 3 times. A hand-set theme is never touched.
 */
export async function classifyPending($: any, snapshot: Snapshot, today: string, groups: AppGroups = NO_GROUPS): Promise<void> {
  try { await syncGroups($, snapshot, groups) } catch { /* the model still sorts the rest */ }
  const state = await readThemeState($)
  const pending = snapshot.sessions.filter(s => isUnthemed(state.themes[s.id])).slice(0, PER_POLL)
  if (pending.length === 0) return
  // A fallback is only a folder label (`No folder`): offering it would invite a catch-all.
  const themes = [...new Set([...groups.names, ...Object.values(state.themes).filter(e => e.source !== 'fallback').map(e => e.theme)])]
  const rules = await readRules($)
  for (const s of pending) {
    const project = snapshot.projects[s.id]?.label ?? projectFor(s.cwd, null).label
    try { await classifyOne($, s, project, themes, rules, today) } catch { /* the next poll tries again */ }
  }
}

/** Move a session to a theme by hand; this always wins over the classifier. */
export async function setSessionTheme($: any, sessionId: string, theme: string): Promise<void> {
  await $.store.set(THEME_PREFIX + sessionId, { theme, source: 'manual' } satisfies ThemeEntry)
}

/** Put a session back in step with its app section. */
export async function followAppSection($: any, sessionId: string, section: string): Promise<void> {
  await $.store.set(THEME_PREFIX + sessionId, { theme: section, source: 'group' } satisfies ThemeEntry)
}

/** Set a theme's deadline by hand. */
export async function setThemeDeadline($: any, theme: string, due: string): Promise<void> {
  await $.store.set(THEME_DUE_PREFIX + theme, { due, source: 'manual' } satisfies ThemeDue)
}

/** Clear a theme's deadline by hand; kept as `cleared` so an extracted date can't bring it back. */
export async function clearThemeDeadline($: any, theme: string): Promise<void> {
  await $.store.set(THEME_DUE_PREFIX + theme, { cleared: true, source: 'manual' } satisfies ThemeDue)
}

/**
 * Drop every theme not set by hand, so the classifier sorts those sessions again. Each key is read with its
 * version and deleted only at that version, so a hand pick made meanwhile in another pane stays.
 */
export async function rethemeAll($: any): Promise<void> {
  for (const key of (await $.store.keys()) as string[]) {
    if (!key.startsWith(THEME_PREFIX)) continue
    const held = (await $.store.get(key, { isVersioned: true })) as { value: ThemeEntry | undefined; version: number }
    if (held.value?.source === 'manual') continue
    await $.store.delete(key, { ifVersion: held.version })
  }
}

/** `/inbox rules`: copy the example rules into place when there are none, never over a file; say where they are. */
export async function ensureRules($: any): Promise<string> {
  const path = await rulesPath($)
  if (await $.fs.exists(path)) return RULES_EXIST
  const example = String(await $.fs.read(`${$.plugin.root}/${EXAMPLE_REL}`))
  const res = await $.fs.write(path, example, { ifVersion: 0 })
  return res?.isSet ? RULES_CREATED : RULES_EXIST
}
