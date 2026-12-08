/** The desktop app's sidebar groups for code sessions: their names, and which chat is in which. */
export type AppGroups = { names: string[]; byLocalId: Record<string, string> }

export const NO_GROUPS: AppGroups = { names: [], byLocalId: {} }

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)

/**
 * Read the groups out of the app's `claude_desktop_config.json`. They sit under
 * `preferences.epitaxyPrefs['dframe-group-scopes']`, one scope per account and org, each with
 * `groups` ({ id, name, mode }) and `assignments` (`code:<localId>` to a group id).
 * This is the app's own internal shape, so anything unexpected gives no groups rather than an error.
 */
export function parseAppGroups(config: unknown): AppGroups {
  const prefs = isObj(config) && isObj(config.preferences) ? config.preferences.epitaxyPrefs : undefined
  const scopes = isObj(prefs) ? prefs['dframe-group-scopes'] : undefined
  if (!isObj(scopes)) return { names: [], byLocalId: {} }
  const names: string[] = []
  const byLocalId: Record<string, string> = {}
  for (const scope of Object.values(scopes)) {
    if (!isObj(scope) || !Array.isArray(scope.groups)) continue
    const byId = new Map<string, string>()
    for (const g of scope.groups) {
      if (!isObj(g) || typeof g.id !== 'string' || typeof g.name !== 'string') continue
      if (g.mode !== undefined && g.mode !== 'code') continue
      const name = g.name.trim()
      if (!name) continue
      byId.set(g.id, name)
    }
    if (isObj(scope.assignments)) {
      for (const [key, id] of Object.entries(scope.assignments)) {
        if (!key.startsWith('code:') || typeof id !== 'string') continue
        const name = byId.get(id)
        if (!name) continue
        byLocalId[key.slice(5)] = name
      }
    }
    for (const name of byId.values()) if (!names.includes(name)) names.push(name)
  }
  return { names, byLocalId }
}
