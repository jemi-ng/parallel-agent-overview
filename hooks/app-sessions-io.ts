import { NO_GROUPS, parseAppGroups, type AppGroups } from './core/app-groups'
import { parseAppSession, type AppSession } from './core/app-sessions'

/**
 * Read the desktop app's per-session records. `$.fs` has no `~` or globs, so HOME comes from
 * `$.env` and the two directory levels (<account>/<org>) are walked. A missing folder means
 * no desktop app (ok, empty); a failure to list the root means unavailable. One bad file or
 * folder is skipped, not fatal.
 */
export async function readAppSessions($: any): Promise<{ sessions: AppSession[]; isAvailable: boolean }> {
  try {
    const home = await $.env.get('HOME')
    if (typeof home !== 'string' || home === '') throw new Error('no HOME')
    const root = `${home}/Library/Application Support/Claude/claude-code-sessions`
    if (!(await $.fs.exists(root))) return { sessions: [], isAvailable: true }
    const sessions: AppSession[] = []
    for (const account of await $.fs.list(root)) {
      if (account.kind !== 'dir') continue
      let orgs: any[]
      try { orgs = await $.fs.list(`${root}/${account.name}`) } catch { continue }
      for (const org of orgs) {
        if (org.kind !== 'dir') continue
        const dir = `${root}/${account.name}/${org.name}`
        let files: any[]
        try { files = await $.fs.list(dir) } catch { continue }
        for (const f of files) {
          if (f.kind !== 'file' || !f.name.startsWith('local_') || !f.name.endsWith('.json')) continue
          try {
            const parsed = parseAppSession(JSON.parse(await $.fs.read(`${dir}/${f.name}`)))
            if (parsed) sessions.push(parsed)
          } catch { /* skip this file */ }
        }
      }
    }
    return { sessions, isAvailable: true }
  } catch {
    return { sessions: [], isAvailable: false }
  }
}

/** The app's sidebar groups, read from its config file; none when it is missing or unreadable. */
export async function readAppGroups($: any): Promise<AppGroups> {
  try {
    const home = await $.env.get('HOME')
    if (typeof home !== 'string' || home === '') return NO_GROUPS
    const path = `${home}/Library/Application Support/Claude/claude_desktop_config.json`
    if (!(await $.fs.exists(path))) return NO_GROUPS
    return parseAppGroups(JSON.parse(String(await $.fs.read(path))))
  } catch {
    return NO_GROUPS
  }
}
