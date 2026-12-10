import type { ThemeState } from './themes'
import type { BoardSession, Snapshot } from './types'

/** Everything the views draw, made up: for `/inbox demo` and the README screenshots. */
export type DemoData = {
  snapshot: Snapshot
  themes: ThemeState
  appGroups: string[]
  /** App section by session id, as the leader stores it. */
  sectionOf: Record<string, string>
}

const MIN = 60_000
const HOUR = 60 * MIN

/** `today` (YYYY-MM-DD) plus `days`, as YYYY-MM-DD. */
function addDays(today: string, days: number): string {
  const [y, m, d] = today.split('-').map(Number)
  return new Date(Date.UTC(y!, m! - 1, d! + days)).toISOString().slice(0, 10)
}

type Seed = Partial<BoardSession> & Pick<BoardSession, 'name' | 'column'> & { project: string; section: string }

/** Invented sessions only: no name, folder or prompt here comes from anyone's real work. */
const SEEDS: (Seed & { ago: number })[] = [
  { name: 'Fix flaky upload test', column: 'needs', surface: 'terminal', project: 'photo-app', section: 'Photo app',
    waitingFor: 'permission prompt', waitingDetail: 'Bash: npm test', ago: 25 * MIN },
  { name: 'Draft cover letter', column: 'needs', surface: 'desktop', project: 'none', section: 'Job hunt',
    waitingFor: 'input needed', waitingDetail: 'Which of the two roles should I lead with?', ago: 11 * MIN },
  { name: 'Add dark mode', column: 'working', surface: 'desktop', project: 'photo-app', section: 'Photo app',
    firstPrompt: 'Add a dark mode toggle to the settings screen', ago: 2 * MIN },
  { name: 'Edit vlog script', column: 'working', surface: 'desktop', project: 'none', section: 'YouTube',
    firstPrompt: 'Tighten the intro of my home lab tour script to under 30 seconds', ago: 6 * MIN },
  { name: 'Nightly data export', column: 'working', kind: 'background', surface: null, project: 'data-pipeline',
    section: 'Data pipeline', firstPrompt: 'Export yesterday\'s events to the warehouse', ago: 23 * MIN },
  { name: 'Thumbnail ideas', column: 'done', surface: 'desktop', project: 'none', section: 'Job hunt',
    summary: 'Five thumbnail concepts for the portfolio walkthrough video.', ago: 40 * MIN },
  { name: 'Compare energy tariffs', column: 'done', surface: 'desktop', project: 'none', section: 'Home admin',
    summary: 'The fixed tariff saves about 12% a year for your usage.', ago: 2 * HOUR },
  { name: 'Explain self-attention', column: 'done', surface: 'terminal', project: 'ml-notes', section: 'Learning',
    ago: 26 * HOUR },
]

/** App sections: the cover letter and vlog chats are filed there; the thumbnail chat was moved off YouTube. */
const APP_SECTION: Record<string, string> = {
  'Draft cover letter': 'Job hunt',
  'Edit vlog script': 'YouTube',
  'Thumbnail ideas': 'YouTube',
}

const slug = (name: string) => 'demo-' + name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')

export function demoData(now: number, today: string): DemoData {
  const sessions: BoardSession[] = []
  const projects: Snapshot['projects'] = {}
  const themes: ThemeState = { themes: {}, dues: {} }
  const sectionOf: Record<string, string> = {}
  for (const { project, section, ago, ...seed } of SEEDS) {
    const id = slug(seed.name)
    const cwd = project === 'none' ? '/Users/demo' : `/Users/demo/code/${project}`
    sessions.push({ id, cwd, kind: 'interactive', surface: null, isUnknown: false, since: now - ago, ...seed })
    projects[id] = project === 'none' ? { key: 'none', label: 'No folder' } : { key: cwd, label: project }
    const app = APP_SECTION[seed.name]
    if (app) sectionOf[id] = app
    themes.themes[id] = { theme: section, source: app === undefined ? 'auto' : app === section ? 'group' : 'manual' }
  }
  themes.dues['Job hunt'] = { due: addDays(today, 2), source: 'manual' }
  themes.dues['Photo app'] = { due: addDays(today, 9), source: 'auto' }
  return {
    snapshot: { at: now, sessions, projects, appSource: 'ok' },
    themes,
    appGroups: ['Job hunt', 'YouTube'],
    sectionOf,
  }
}
