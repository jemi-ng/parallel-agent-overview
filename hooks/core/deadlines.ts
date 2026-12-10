import { projectFor } from './group'
import { dueDate, type ThemeState } from './themes'
import type { BoardSession, Snapshot } from './types'

/**
 * A session's section. A fallback section is the session's folder: read the label as it is now, so a
 * renamed one (a home folder) follows.
 */
export function sectionOfSession(s: BoardSession, themes: ThemeState, projects: Snapshot['projects']): string | undefined {
  const t = themes.themes[s.id]
  return t?.source === 'fallback' ? projects[s.id]?.label ?? projectFor(s.cwd, null).label : t?.theme
}

/** A session's deadline: its section's, when one is set. */
export function dueOfFor(themes: ThemeState, projects: Snapshot['projects']): (s: BoardSession) => string | undefined {
  return s => {
    const t = sectionOfSession(s, themes, projects)
    return t ? dueDate(themes.dues[t]) : undefined
  }
}
