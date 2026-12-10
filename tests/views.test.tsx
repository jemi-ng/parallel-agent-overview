import { expect, mock, test } from 'claude-code/testing'
import { NOW, snapshot } from './fixtures/snapshot'
import type { Snapshot } from '../hooks/core/types'
import { EVAL_CASES } from '../evals/themes'
import { localDay, shiftMonth } from '../hooks/core/themes'

const UNKNOWN_COPY = 'Status unknown: this session started before Agent Inbox was running.'
const SURFACES = ['desktop', 'terminal'] as const

const mem = new Map<string, unknown>()
/** Versions of keys written through the store; a key seeded straight into `mem` stands at 1. */
const vers = new Map<string, number>()
const statuses: (string | undefined)[] = []
/** Every command.register call, in order. */
const registered: any[] = []
const opens: any[] = []
let runner: (argv: readonly string[]) => { exitCode: number; stdout: string; stderr: string } =
  () => ({ exitCode: 1, stdout: '', stderr: '' })
let panes: { id: string; title: string; isShown: boolean; isFocused: boolean; isPlaced: boolean }[] = []

/** In-memory store beneath the plugin; another session holds the lease, so nothing polls. */
function boot(on: any, seed: Snapshot | null = snapshot) {
  const clock = mock.clock(on, { now: NOW })
  runner = () => ({ exitCode: 1, stdout: '', stderr: '' })
  mem.clear(); statuses.length = 0; registered.length = 0; opens.length = 0; panes = []
  mem.set('lease', { owner: 'someone-else', until: NOW + 10_000_000 })
  if (seed) mem.set('snapshot', JSON.parse(JSON.stringify(seed)))
  vers.clear()
  const version = (k: string) => vers.get(k) ?? (mem.has(k) ? 1 : 0)
  on('store.get', (_$: any, e: any) =>
    e.isVersioned ? { value: mem.get(e.key), version: version(e.key) } : { value: mem.get(e.key) })
  on('store.set', (_$: any, e: any) => {
    if (e.ifVersion !== undefined && version(e.key) !== e.ifVersion) {
      return { value: { isSet: false, version: version(e.key) } }
    }
    vers.set(e.key, version(e.key) + 1)
    mem.set(e.key, JSON.parse(JSON.stringify(e.value)))
    return { value: e.ifVersion !== undefined ? { isSet: true, version: vers.get(e.key) } : undefined }
  })
  on('store.delete', (_$: any, e: any) => {
    if (e.ifVersion !== undefined && version(e.key) !== e.ifVersion) {
      return { value: { isDeleted: false, version: version(e.key) } }
    }
    mem.delete(e.key); vers.delete(e.key)
    return { value: e.ifVersion !== undefined ? { isDeleted: true, version: 0 } : undefined }
  })
  on('store.keys', () => ({ value: [...mem.keys()] }))
  on('session.id', () => ({ value: 'me' }))
  on('session.start', (_$: any, e: any) => ({ cwd: e.cwd }))
  on('command.register', (_$: any, e: any) => { registered.push(e); return { value: { command: e.name } } })
  on('ui.open', (_$: any, e: any) => { opens.push(e); return { value: { isPlaced: true } } })
  on('ui.close', (_$: any, e: any) => { opens.push({ id: e.id, closed: true }); return { value: undefined } })
  on('ui.status', (_$: any, e: any) => { statuses.push(e.text); return { value: undefined } })
  on('process.run', (_$: any, e: any) => ({ value: runner(e.argv) }))
  on('command.run', () => ({}))
  on('ui.panes', () => ({ value: panes }))
  return clock
}

const pane = (surface: (typeof SURFACES)[number], placement: 'dock' | 'full' | 'widget', bodyColumns = 40) => ({
  plugin: 'agent-inbox',
  surface,
  component: 'Pane',
  requestId: 'agent-inbox',
  props: {
    title: 'Agent inbox', isFocused: false, bodyColumns, placement,
    scroll: { offset: 0, bodyRows: 40 }, view: {},
  },
}) as const

/** Texts of every Text and Button drawn, in document order. */
const texts = async (ui: any): Promise<string[]> =>
  [...await ui.findAll({ type: 'Text' }), ...await ui.findAll({ type: 'Button' })].map((x: any) => x.text)

/** The Box drawn directly around the element keyed `key`. */
function holderOf(tree: any, key: string): any {
  for (const child of tree?.children ?? []) {
    if (child?.props?.key === key) return tree
    const found = holderOf(child, key)
    if (found) return found
  }
  return undefined
}

/** The element keyed `key` in a drawn tree. */
function byKey(tree: any, key: string): any {
  if (tree?.props?.key === key) return tree
  for (const child of tree?.children ?? []) {
    const found = byKey(child, key)
    if (found) return found
  }
  return undefined
}

/** Svgs drawn whose alt starts with `prefix`. */
const svgsAlt = async (ui: any, prefix: string): Promise<any[]> =>
  (await ui.findAll({ type: 'Svg' })).filter((x: any) => String(x.props.alt).startsWith(prefix))

/** The drawn node whose direct child is a Text reading `text`. */
const parentOf = (t: any, text: string): any => {
  for (const k of t?.children ?? []) {
    if (k?.type === 'Text' && (k.children ?? []).join('') === text) return t
    const hit = parentOf(k, text)
    if (hit) return hit
  }
}

/** Section labels: each Text right after a `▾ ` or `▸ ` Text, kept when it matches `re`. */
const sectionLabels = async (ui: any, re: RegExp): Promise<string[]> => {
  const all: string[] = (await ui.findAll({ type: 'Text' })).map((x: any) => x.text as string)
  return all.filter((t, i) => i > 0 && (all[i - 1] === '▾ ' || all[i - 1] === '▸ ') && re.test(t))
}

const MIN = 60_000
const prefsIn = () => mem.get('prefs') as any

for (const surface of SURFACES) {
  test(`dock top row: tabs and ⋯ only, no bell (${surface})`, async ($, on) => {
    boot(on)
    const ui: any = await $.ui.mount(pane(surface, 'dock'))
    expect(await ui.find({ type: 'Text', text: 'Agent inbox' })).toBeUndefined()
    const more = await ui.find({ key: 'toggle-settings' })
    expect(more?.text).toBe('⋯')
    expect(more?.props.plain).toBe(true)
    // The tabs and ⋯ share one row.
    const drawn = await ui.drawn()
    expect(byKey(holderOf(drawn, 'toggle-settings'), 'tab-needs')).toBeDefined()
    expect(await ui.find({ key: 'toggle-notify' })).toBeUndefined()
    expect(await ui.find({ text: /🔔|🔕|⚙/ })).toBeUndefined()
    // The app's own expand button opens the board, so there is no Open board button.
    expect(await ui.find({ key: 'open-board' })).toBeUndefined()
    // The old header controls are gone.
    expect(await ui.find({ text: /Notifications|Group by (status|project)/ })).toBeUndefined()
    await ui.unmount()
  })

  test(`dock tabs: counts, amber Needs you count, no hotkeys (${surface})`, async ($, on) => {
    boot(on)
    const ui: any = await $.ui.mount(pane(surface, 'dock'))
    expect((await ui.find({ key: 'tab-needs' }))?.text).toBe('2 Needs you')
    expect((await ui.find({ key: 'tab-working' }))?.text).toBe('2 Working')
    expect((await ui.find({ key: 'tab-done' }))?.text).toBe('5 Done')
    expect((await ui.find({ type: 'Text', text: '2' }))?.props.color).toBe('warning')
    const drawn = await ui.drawn()
    expect(['tab-needs', 'tab-working', 'tab-done'].map(k => byKey(drawn, k)?.props.hotkey)).toEqual([undefined, undefined, undefined])
    // The old section headers are gone.
    expect(await ui.find({ text: /\((\d+)\)$/ })).toBeUndefined()
    await ui.unmount()
  })

  test(`dock opens on Needs you; the selected tab is the filled one (${surface})`, async ($, on) => {
    boot(on)
    const ui: any = await $.ui.mount(pane(surface, 'dock'))
    expect(await ui.find({ text: 'Fix the push hook' })).toBeDefined()
    expect(await ui.find({ text: 'Pick a database' })).toBeDefined()
    expect(await ui.find({ text: 'Write the docs' })).toBeUndefined()
    const drawn = await ui.drawn()
    expect(byKey(drawn, 'tab-needs').props.plain).toBeUndefined()
    expect(byKey(drawn, 'tab-needs').props.variant).toBe('secondary')
    expect(byKey(drawn, 'tab-working').props.plain).toBe(true)
    expect(byKey(drawn, 'tab-done').props.plain).toBe(true)
    await ui.press({ key: 'tab-working' })
    expect(await ui.find({ text: 'Write the docs' })).toBeDefined()
    expect(await ui.find({ text: 'Fix the push hook' })).toBeUndefined()
    const after = await ui.drawn()
    expect(byKey(after, 'tab-working').props.plain).toBeUndefined()
    expect(byKey(after, 'tab-needs').props.plain).toBe(true)
    await ui.unmount()
  })

  test(`dock opens on Working when nothing needs you (${surface})`, async ($, on) => {
    boot(on, { ...snapshot, sessions: snapshot.sessions.filter(s => s.column !== 'needs') })
    const ui: any = await $.ui.mount(pane(surface, 'dock'))
    expect((await ui.find({ key: 'tab-needs' }))?.text).toBe('Needs you')
    expect(await ui.find({ type: 'Text', text: '0' })).toBeUndefined()
    expect(await ui.find({ text: 'Write the docs' })).toBeDefined()
    await ui.unmount()
  })

  test(`a row: dot, icon, name, question in normal colour, amber wait (${surface})`, async ($, on) => {
    boot(on)
    const ui: any = await $.ui.mount(pane(surface, 'dock'))
    expect((await ui.find({ key: 'open-push-fix' }))?.text).toBe('Fix the push hook')
    expect((await ui.find({ type: 'Text', text: 'Fix the push hook' }))?.props.weight).toBe('semibold')
    expect((await ui.find({ type: 'Text', text: '12 min' }))?.props.color).toBe('warning')
    expect((await ui.find({ type: 'Text', text: '3 min' }))?.props.color).toBe('warning')
    expect(await ui.find({ type: 'Text', text: '12m' })).toBeUndefined()
    // A string query matches part of the text; anchor the old one-letter tiles.
    expect(await ui.findAll({ type: 'Text', text: /^[A-Z]$/ })).toEqual([])
    expect((await ui.find({ type: 'Text', text: 'beta' }))?.props.dimColor).toBe(true)
    const q = await ui.find({ type: 'Text', text: 'Allow git push?' })
    expect(q).toBeDefined()
    expect(q?.props.color).toBeUndefined()
    expect(q?.props.dimColor).toBeFalsy()
    expect(await ui.find({ type: 'Text', text: '"Which database should I use?"' })).toBeDefined()
    expect(await ui.find({ text: /waiting \d|running \d|finished \d|·/ })).toBeUndefined()
    if (surface === 'desktop') {
      expect((await svgsAlt(ui, 'Needs you')).length).toBe(2)
      expect(await ui.find({ type: 'Text', text: '●' })).toBeUndefined()
      // Where it runs is the icon, not a word; its tint is stable per project, and differs between alpha and beta.
      expect(await ui.find({ type: 'Text', text: 'desktop' })).toBeUndefined()
      const icons = (await svgsAlt(ui, 'desktop')).map((x: any) => x.props.source)
      expect(icons.length).toBe(2)
      expect(icons[0]).not.toBe(icons[1])
    } else {
      expect(await ui.find({ type: 'Svg' })).toBeUndefined()
      // The rows' dots are amber `●`s.
      const dots = (await ui.findAll({ type: 'Text', text: '●' })).filter((x: any) => x.props.color === 'warning')
      expect(dots.length).toBe(2)
      expect((await ui.findAll({ type: 'Text', text: 'desktop' })).length).toBe(2)
    }
    await ui.unmount()
  })

  test(`a needs row waiting 30 min or more shows its time in red, with no ring (${surface})`, async ($, on) => {
    boot(on, { ...snapshot, sessions: snapshot.sessions.map(s => s.id === 'push-fix' ? { ...s, since: NOW - 45 * MIN } : s) })
    const ui: any = await $.ui.mount(pane(surface, 'dock'))
    expect((await ui.find({ type: 'Text', text: '45 min' }))?.props.color).toBe('error')
    expect(await svgsAlt(ui, 'Waiting')).toEqual([])
    await ui.unmount()
  })

  test(`unknown needs row: no gauge, keeps ? (${surface})`, async ($, on) => {
    boot(on, { ...snapshot, sessions: snapshot.sessions.filter(s => s.id === 'push-fix').map(s => ({ ...s, isUnknown: true })) })
    const ui: any = await $.ui.mount(pane(surface, 'dock'))
    expect(await ui.find({ type: 'Text', text: '?' })).toBeDefined()
    expect(await svgsAlt(ui, 'Waiting')).toEqual([])
    // No gauge, so the age sits dimmed at the right of line 1, as on Working rows.
    const age = await ui.findAll({ type: 'Text', text: '12 min' })
    expect(age.length).toBe(1)
    expect(age[0].props.dimColor).toBe(true)
    expect(age[0].props.color).toBeUndefined()
    await ui.unmount()
  })

  test(`a No folder session: grey icon, no project label on line 3 (${surface})`, async ($, on) => {
    const scratch = '/Users/me/Library/Application Support/Claude/scratch-workspaces/x/scratch'
    boot(on, { ...snapshot, sessions: snapshot.sessions.filter(s => s.id === 'push-fix' || s.id === 'docs')
      .map(s => s.id === 'push-fix' ? { ...s, name: '7 ideas', cwd: scratch } : s),
      projects: { ...snapshot.projects, 'push-fix': { key: 'none', label: 'No folder' } } })
    const ui: any = await $.ui.mount(pane(surface, 'dock'))
    expect(await ui.find({ type: 'Text', text: 'No folder' })).toBeUndefined()
    expect(await ui.find({ type: 'Text', text: /^7$/ })).toBeUndefined()
    if (surface === 'desktop') {
      expect(String((await svgsAlt(ui, 'desktop'))[0]?.props.source)).toContain('#8a8a8a')
    } else {
      expect(await ui.find({ type: 'Text', text: 'desktop' })).toBeDefined()
    }
    await ui.unmount()
  })

  test(`the folder line leads with a folder in the row icon's tint (${surface})`, async ($, on) => {
    boot(on)
    const ui: any = await $.ui.mount(pane(surface, 'dock'))
    if (surface === 'desktop') {
      const drawn = await ui.drawn()
      const line = parentOf(drawn, 'beta')
      const folder = line?.children?.find((x: any) => x?.type === 'Svg')
      expect(folder?.props.alt).toBe('Folder')
      // Same project, same tint: the folder's colour is one of the row icons' colours, never the No folder grey.
      const hexOf = (src: any) => /#[0-9a-f]{6}/i.exec(String(src))?.[0]
      const iconHexes = (await svgsAlt(ui, 'desktop')).map((x: any) => hexOf(x.props.source))
      expect(iconHexes).toContain(hexOf(folder?.props.source))
      expect(hexOf(folder?.props.source)).not.toBe('#8a8a8a')
      expect(await ui.find({ type: 'Text', text: 'beta/' })).toBeUndefined()
    } else {
      // No icons on the terminal: a trailing slash says it's a folder.
      expect((await ui.find({ type: 'Text', text: 'beta/' }))?.props.dimColor).toBe(true)
    }
    await ui.unmount()
  })

  test(`Working rows show the first prompt; Done rows the wrap-up line (${surface})`, async ($, on) => {
    boot(on)
    const ui: any = await $.ui.mount(pane(surface, 'dock'))
    await ui.press({ key: 'tab-working' })
    expect((await ui.find({ type: 'Text', text: 'Write the setup guide for new users' }))?.props.dimColor).toBe(true)
    expect((await ui.find({ type: 'Text', text: '5 min' }))?.props.dimColor).toBe(true)
    expect((await ui.find({ type: 'Text', text: 'Run the tests' }))?.props.weight).toBeUndefined()
    await ui.press({ key: 'tab-done' })
    expect((await ui.find({ type: 'Text', text: 'Fixed 12 lint warnings in the parser.' }))?.props.dimColor).toBe(true)
    expect((await ui.find({ type: 'Text', text: '2 h ago' }))?.props.dimColor).toBe(true)
    await ui.unmount()
  })

  test(`the board's Working heading pulses while something runs; the dock's tabs don't (${surface})`, async ($, on) => {
    boot(on)
    const dock: any = await $.ui.mount(pane(surface, 'dock'))
    expect(await svgsAlt(dock, 'Running')).toEqual([])
    expect((await dock.findAll({ type: 'Text', text: '●' })).filter((x: any) => x.props.dimColor)).toEqual([])
    await dock.unmount()
    const ui: any = await $.ui.mount(pane(surface, 'full', 120))
    // The Needs-you rows draw their own dots: the pulse is the Running Svg, or the dim `●`.
    const dimDots = async (u: any) => (await u.findAll({ type: 'Text', text: '●' })).filter((x: any) => x.props.dimColor)
    if (surface === 'desktop') {
      const svg = (await svgsAlt(ui, 'Running'))[0]
      expect(svg?.props.isInteractive).toBe(true)
      expect(String(svg?.props.source)).toContain('prefers-reduced-motion')
      expect(await ui.find({ type: 'Text', text: '●' })).toBeUndefined()
    } else {
      expect((await dimDots(ui)).length).toBe(1)
    }
    await ui.unmount()
    mem.set('snapshot', { ...snapshot, sessions: snapshot.sessions.filter(s => s.column !== 'working') })
    const idle: any = await $.ui.mount(pane(surface, 'full', 120))
    expect(await svgsAlt(idle, 'Running')).toEqual([])
    expect(await dimDots(idle)).toEqual([])
    await idle.unmount()
  })

  test(`Done tab: Today and Earlier labels, Clear done at the bottom (${surface})`, async ($, on) => {
    boot(on, { ...snapshot, sessions: snapshot.sessions.map(s => s.id === 'done-1' ? { ...s, since: NOW - 3 * 24 * 60 * MIN } : s) })
    const ui: any = await $.ui.mount(pane(surface, 'dock'))
    expect((await ui.find({ key: 'tab-done' }))?.text).toBe('5 Done')
    await ui.press({ key: 'tab-done' })
    const all = await texts(ui)
    const textsOnly = (await ui.findAll({ type: 'Text' })).map((x: any) => x.text)
    expect(textsOnly.indexOf('Today')).toBeGreaterThan(-1)
    expect(textsOnly.indexOf('Today')).toBeLessThan(textsOnly.indexOf('Earlier'))
    expect(await ui.find({ text: 'Old refactor' })).toBeDefined()
    expect(all).toContain('Clear done')
    const drawn = await ui.drawn()
    const order: string[] = []
    const walk = (t: any) => { if (t?.props?.key) order.push(t.props.key); for (const c of t?.children ?? []) walk(c) }
    walk(drawn)
    expect(order.indexOf('clear-done')).toBeGreaterThan(order.indexOf('open-done-1'))
    await ui.unmount()
  })

  test(`empty tabs say so; Needs you offers Show working (${surface})`, async ($, on) => {
    boot(on, { ...snapshot, sessions: snapshot.sessions.filter(s => s.column === 'working') })
    const ui: any = await $.ui.mount(pane(surface, 'dock'))
    await ui.press({ key: 'tab-needs' })
    expect(await ui.find({ type: 'Text', text: 'Nothing needs you right now' })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: '2 working' })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /^Next deadline/ })).toBeUndefined()
    await ui.press({ key: 'show-working' })
    expect(await ui.find({ text: 'Write the docs' })).toBeDefined()
    await ui.press({ key: 'tab-done' })
    expect(await ui.find({ type: 'Text', text: 'Nothing finished yet.' })).toBeDefined()
    expect((await ui.find({ key: 'tab-done' }))?.text).toBe('Done')
    expect(await ui.find({ key: 'clear-done' })).toBeUndefined()
    await ui.unmount()
    mem.set('snapshot', { ...snapshot, sessions: snapshot.sessions.filter(s => s.column === 'done') })
    const idle: any = await $.ui.mount(pane(surface, 'dock'))
    await idle.press({ key: 'tab-working' })
    expect(await idle.find({ type: 'Text', text: 'Nothing is running.' })).toBeDefined()
    await idle.press({ key: 'tab-needs' })
    expect(await idle.find({ type: 'Text', text: 'Nothing needs you right now' })).toBeDefined()
    expect(await idle.find({ key: 'show-working' })).toBeUndefined()
    await idle.unmount()
  })

  test(`empty Needs you names the next deadline (${surface})`, async ($, on) => {
    boot(on, { ...snapshot, sessions: snapshot.sessions.filter(s => s.column === 'working') })
    mem.set('theme:tests', { theme: 'Beta work', source: 'manual' })
    mem.set('themeDue:Beta work', { due: '2026-12-20', source: 'manual' })
    const ui: any = await $.ui.mount(pane(surface, 'dock'))
    await ui.press({ key: 'tab-needs' })
    expect(await ui.find({ type: 'Text', text: 'Next deadline: Beta work, ' })).toBeDefined()
    const due = (await ui.findAll({ type: 'Text', text: 'due Dec 20' })).find((x: any) => x.text === 'due Dec 20')
    expect(due).toBeDefined()
    expect(due.props.color).toBeUndefined()
    expect(due.props.dimColor).toBe(true)
    await ui.unmount()
  })

  test(`empty Needs you draws a due-soon deadline's due text in error (${surface})`, async ($, on) => {
    boot(on, { ...snapshot, sessions: snapshot.sessions.filter(s => s.column === 'working') })
    const d = new Date(NOW)
    const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
    mem.set('theme:tests', { theme: 'Beta work', source: 'manual' })
    mem.set('themeDue:Beta work', { due: today, source: 'manual' })
    const ui: any = await $.ui.mount(pane(surface, 'dock'))
    await ui.press({ key: 'tab-needs' })
    const due = (await ui.findAll({ type: 'Text', text: 'due today' })).find((x: any) => x.text === 'due today')
    expect(due).toBeDefined()
    expect(due.props.color).toBe('error')
    const lead = await ui.find({ type: 'Text', text: 'Next deadline: Beta work, ' })
    expect(lead?.props.dimColor).toBe(true)
    // The due text is a sibling of the dim lead in a row Box, not nested in a dimmed Text.
    expect(parentOf(await ui.drawn(), 'due today')?.type).toBe('Box')
    expect(parentOf(await ui.drawn(), 'Next deadline: Beta work, ')?.type).toBe('Box')
    await ui.unmount()
  })

  test(`full: three columns headed like the tabs, rows flat under Status (${surface})`, async ($, on) => {
    boot(on)
    const ui: any = await $.ui.mount(pane(surface, 'full', 120))
    const heads = (await ui.findAll({ type: 'Text', text: /^(\d+ (Needs you|Working|Done)|Done)$/ })).map((x: any) => x.text)
    expect(heads).toEqual(['2 Needs you', '2 Working', '5 Done'])
    expect(await ui.find({ text: 'Bump deps' })).toBeDefined()
    expect(await ui.find({ text: 'Fix the push hook' })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /^(alpha|beta|gamma)\/?$/ })).toBeDefined() // line 3 names the folder (a trailing / on the terminal)
    expect(await ui.find({ key: 'tab-needs' })).toBeUndefined()
    await ui.unmount()
  })

  test(`full: grouped by project under dim labels in deadline order (${surface})`, async ($, on) => {
    boot(on)
    mem.set('prefs', { grouping: 'project' })
    mem.set('theme:tests', { theme: 'Beta work', source: 'manual' })
    mem.set('themeDue:Beta work', { due: '2026-12-20', source: 'manual' })
    const ui: any = await $.ui.mount(pane(surface, 'full', 120))
    const labels = await sectionLabels(ui, /^(alpha|beta|gamma)$/)
    // Needs you: beta, alpha; Working: beta, alpha; Done: alpha, gamma. Rows don't repeat their label.
    expect(labels).toEqual(['beta', 'alpha', 'beta', 'alpha', 'alpha', 'gamma'])
    expect((await ui.find({ type: 'Text', text: 'gamma' }))?.props.dimColor).toBeFalsy()
    expect((await ui.find({ type: 'Text', text: 'gamma' }))?.props.weight).toBe('semibold')
    expect((await ui.find({ type: 'Text', text: 'gamma' }))?.props.wrap).toBe('truncate-end')
    // The label's Box takes the row's slack at width 0, so a long label cuts with … and the due tag stays seated.
    const box = holderOf(await ui.drawn(), 'fold-done-/Users/me/code/gamma')
    expect(box?.props.width).toBe(0)
    expect(box?.props.flexGrow).toBe(1)
    expect(await ui.find({ text: /\(\d+\)$/ })).toBeUndefined()
    await ui.unmount()
  })

  test(`section headers: a band at the left edge, the label bold with its count (${surface})`, async ($, on) => {
    boot(on)
    mem.set('prefs', { grouping: 'project' })
    const ui: any = await $.ui.mount(pane(surface, 'dock'))
    const drawn = await ui.drawn()
    const key = 'fold-needs-/Users/me/code/beta'
    expect((await ui.find({ key }))?.text).toBe('▾ beta')
    const label = await ui.find({ type: 'Text', text: 'beta' })
    expect(label?.props.weight).toBe('semibold')
    expect(label?.props.dimColor).toBeFalsy()
    // The band is the whole header line: the label column, then the due tag and deadline controls.
    const header = byKey(drawn, 'section-needs-/Users/me/code/beta')
    expect(byKey(header, key)).toBeDefined()
    expect(header?.props.backgroundColor).toBe(surface === 'desktop' ? 'rgba(127, 127, 127, 0.12)' : undefined)
    expect(header?.props.paddingLeft ?? 0).toBe(0)
    // The count sits after the label, dim, as a bare number.
    expect(holderOf(drawn, key)?.children?.at(-1)?.type).toBe('Text')
    expect((await ui.find({ type: 'Text', text: /^1$/ }))?.props.dimColor).toBe(true)
    await ui.unmount()
  })

  test(`sections breathe on the desktop: padded bands, a gap before each later section, indented rows (${surface})`, async ($, on) => {
    boot(on)
    mem.set('prefs', { grouping: 'project' })
    const ui: any = await $.ui.mount(pane(surface, 'dock'))
    const drawn = await ui.drawn()
    const desk = surface === 'desktop'
    const band = byKey(drawn, 'section-needs-/Users/me/code/beta')
    expect([band?.props.paddingX ?? 0, band?.props.paddingY ?? 0]).toEqual(desk ? [1, 0.5] : [0, 0])
    // Only a later section gets the gap above it.
    const [first, second] = await sectionLabels(ui, /^(alpha|beta)$/)
    expect(byKey(drawn, `sec-needs-/Users/me/code/${first}`)?.props.marginTop ?? 0).toBe(0)
    expect(byKey(drawn, `sec-needs-/Users/me/code/${second}`)?.props.marginTop ?? 0).toBe(desk ? 1 : 0)
    expect(byKey(drawn, 'rows-needs-/Users/me/code/beta')?.props.paddingLeft ?? 0).toBe(desk ? 1 : 0)
    expect(byKey(drawn, 'row-push-fix')?.props.marginBottom).toBe(desk ? 1.5 : 1)
    await ui.unmount()
  })

  test(`pressing a section header folds its rows and pressing again opens them (${surface})`, async ($, on) => {
    boot(on)
    mem.set('prefs', { grouping: 'project' })
    const ui: any = await $.ui.mount(pane(surface, 'dock'))
    const key = 'fold-needs-/Users/me/code/beta'
    expect(await ui.find({ text: 'Fix the push hook' })).toBeDefined()
    await ui.press({ key })
    expect(await ui.find({ text: 'Fix the push hook' })).toBeUndefined()
    expect((await ui.find({ key }))?.text).toBe('▸ beta')
    // The other section stays open, and the folded one still counts its rows.
    expect(await ui.find({ text: 'Pick a database' })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /^1$/ })).toBeDefined()
    await ui.press({ key })
    expect(await ui.find({ text: 'Fix the push hook' })).toBeDefined()
    expect((await ui.find({ key }))?.text).toBe('▾ beta')
    await ui.unmount()
  })

  test(`a row drops its folder line when the section already names that folder (${surface})`, async ($, on) => {
    boot(on)
    mem.set('prefs', { grouping: 'theme' })
    mem.set('theme:push-fix', { theme: 'Beta', source: 'manual' })
    const ui: any = await $.ui.mount(pane(surface, 'dock'))
    expect(await ui.find({ text: 'Fix the push hook' })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /^beta\/?$/ })).toBeUndefined()
    // A folder that differs from its section still shows.
    expect(await ui.find({ type: 'Text', text: /^alpha\/?$/ })).toBeDefined()
    await ui.unmount()
  })

  test(`widget: dot, need count and longest wait (${surface})`, async ($, on) => {
    boot(on)
    const ui: any = await $.ui.mount(pane(surface, 'widget'))
    const text = (await ui.find({ key: 'widget-open' }))?.text
    expect(text).toContain('● 2 need you')
    expect(text).toContain('longest 12 min')
    const age = (await ui.findAll({ type: 'Text', text: '12 min' })).find((x: any) => x.text === '12 min')
    expect(age?.props.color).toBe('warning')
    expect(age?.props.dimColor).toBeUndefined()
    await ui.unmount()
    mem.set('snapshot', { ...snapshot, sessions: snapshot.sessions.filter(s => s.column === 'working') })
    const idle: any = await $.ui.mount(pane(surface, 'widget'))
    const idleText = (await idle.find({ key: 'widget-open' }))?.text
    expect(idleText).toContain('2 working')
    expect(idleText).not.toContain('●')
    await idle.unmount()
  })

  test(`widget: dot is amber, a 30+ min wait is red, an empty inbox says so (${surface})`, async ($, on) => {
    boot(on, { ...snapshot, sessions: snapshot.sessions.map(s => s.id === 'push-fix' ? { ...s, since: NOW - 45 * 60_000 } : s) })
    const ui: any = await $.ui.mount(pane(surface, 'widget'))
    const exact = async (text: string) => (await ui.findAll({ type: 'Text', text })).find((x: any) => x.text === text)
    expect((await exact('● 2 need you'))?.props.color).toBe('warning')
    expect((await exact('45 min'))?.props.color).toBe('error')
    expect((await exact('45 min'))?.props.dimColor).toBeUndefined()
    await ui.unmount()
    mem.set('snapshot', { ...snapshot, sessions: snapshot.sessions.filter(s => s.column === 'done') })
    const none: any = await $.ui.mount(pane(surface, 'widget'))
    expect((await none.find({ key: 'widget-open' }))?.text).toBe('Nothing running')
    await none.unmount()
  })

  test(`unknown row shows ? and the exact copy (${surface})`, async ($, on) => {
    boot(on)
    const ui: any = await $.ui.mount(pane(surface, 'dock'))
    await ui.press({ key: 'tab-done' })
    expect(await ui.find({ type: 'Text', text: '?' })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: UNKNOWN_COPY })).toBeDefined()
    await ui.unmount()
  })

  test(`empty snapshot says how to start (${surface})`, async ($, on) => {
    boot(on, { at: NOW, sessions: [], projects: {} })
    const ui: any = await $.ui.mount(pane(surface, 'dock'))
    expect(await ui.find({ text: 'No sessions running. Start one and it shows up here.' })).toBeDefined()
    expect(await ui.find({ key: 'tab-needs' })).toBeUndefined()
    await ui.unmount()
  })

  test(`an error line shows above the tabs (${surface})`, async ($, on) => {
    boot(on, { ...snapshot, error: "Couldn't refresh sessions. Retrying." })
    const ui: any = await $.ui.mount(pane(surface, 'dock'))
    const all = (await ui.findAll({ type: 'Text' })).map((x: any) => x.text)
    const err = all.indexOf("Couldn't refresh sessions. Retrying.")
    expect(err).toBeGreaterThan(-1)
    expect(err).toBeLessThan(all.indexOf('Fix the push hook') === -1 ? all.indexOf('Allow git push?') : all.indexOf('Fix the push hook'))
    await ui.unmount()
  })

  test(`Notify line toggles notifications (${surface})`, async ($, on) => {
    boot(on)
    const ui: any = await $.ui.mount(pane(surface, 'dock'))
    await ui.press({ key: 'toggle-settings' })
    const line = await ui.find({ key: 'toggle-notify' })
    expect(line?.props.plain).toBe(true)
    expect(line?.props.label).toBe('Notify when a session needs you, on')
    expect((await ui.find({ key: 'toggle-notify-label' }))?.text).toBe('Notify when a session needs you')
    expect(line?.text).toBe('On')
    expect((await ui.find({ type: 'Text', text: 'On' }))?.props.color).toBe('success')
    await ui.press({ key: 'toggle-notify' })
    expect(prefsIn().notify).toBe(false)
    const off = await ui.find({ key: 'toggle-notify' })
    expect(off?.text).toContain('Off')
    expect(off?.props.label).toBe('Notify when a session needs you, off')
    await ui.press({ key: 'toggle-notify' })
    expect(prefsIn().notify).toBe(true)
    await ui.unmount()
  })

  test(`settings shows Group by; Project groups within the tab and persists (${surface})`, async ($, on) => {
    boot(on)
    const ui: any = await $.ui.mount(pane(surface, 'dock'))
    expect(await ui.find({ key: 'group-status' })).toBeUndefined()
    await ui.press({ key: 'toggle-settings' })
    expect(await ui.find({ type: 'Text', text: 'Group by' })).toBeDefined()
    const seg = ['group-status', 'group-theme', 'group-project']
    expect(await Promise.all(seg.map(async k => (await ui.find({ key: k }))?.text))).toEqual(['Status', 'Section', 'Folder'])
    expect((await ui.find({ key: 'group-status' }))?.props.variant).toBe('secondary')
    expect((await ui.find({ key: 'group-project' }))?.props.plain).toBe(true)
    await ui.press({ key: 'group-project' })
    expect(prefsIn().grouping).toBe('project')
    expect((await ui.find({ key: 'group-project' }))?.props.variant).toBe('secondary')
    // ⋯ closes and reopens the panel.
    await ui.press({ key: 'toggle-settings' })
    expect(await ui.find({ key: 'group-status' })).toBeUndefined()
    await ui.press({ key: 'toggle-settings' })
    expect(await ui.find({ key: 'group-status' })).toBeDefined()
    await ui.unmount()
    const again: any = await $.ui.mount(pane(surface, 'dock'))
    // Needs you holds one beta and one alpha session: a dim label each, ties by name; rows drop the project.
    const labels = (await again.findAll({ type: 'Text', text: /^(alpha|beta|gamma)$/ })).map((x: any) => x.text)
    expect(labels).toEqual(['alpha', 'beta'])
    // The settings panel is this pane's state: still open after the remount, and ⋯ hides it.
    expect(await again.find({ key: 'group-project' })).toBeDefined()
    await again.press({ key: 'toggle-settings' })
    expect(await again.find({ key: 'group-project' })).toBeUndefined()
    await again.unmount()
  })

  test(`settings panel: the hint and Group by line up with the switch lines' text (${surface})`, async ($, on) => {
    boot(on)
    const ui: any = await $.ui.mount(pane(surface, 'dock'))
    await ui.press({ key: 'toggle-settings' })
    const drawn = await ui.drawn()
    // A plain Button's text sits BUTTON_INSET in on the desktop; plain Text beside it pads by the same.
    const inset = surface === 'desktop' ? 0.5 : 0
    expect(parentOf(drawn, 'Off sorts by deadline')?.props.paddingLeft ?? 0).toBe(inset)
    expect(parentOf(drawn, 'Group by')?.props.paddingLeft ?? 0).toBe(inset)
    // On/Off end BUTTON_INSET short of the right edge; the Group by strip ends there too.
    expect(holderOf(drawn, 'group-status')?.props.paddingRight ?? 0).toBe(inset)
    await ui.unmount()
  })

  test(`settings panel: each line spans the panel, label at the left and its state at the right edge (${surface})`, async ($, on) => {
    boot(on)
    const ui: any = await $.ui.mount(pane(surface, 'dock'))
    await ui.press({ key: 'toggle-settings' })
    const drawn = await ui.drawn()
    const lines: [string, string][] = [
      ['toggle-sort', 'Sort by waiting time'],
      ['toggle-notify', 'Notify when a session needs you'],
      ['toggle-auto-open', 'Open in every chat'],
    ]
    for (const [key, label] of lines) {
      // The label takes the room left over, so the state is pushed to the right edge at any width.
      const labelColumn = holderOf(drawn, `${key}-label`)
      expect(labelColumn?.props.flexGrow).toBe(1)
      expect(labelColumn?.props.width).toBe(0)
      expect((await ui.find({ key: `${key}-label` }))?.text).toBe(label)
      expect(byKey(drawn, `${key}-label`)?.children?.[0]?.props?.wrap).toBe('truncate-end')
      const line = holderOf(drawn, key)
      expect(line?.props.flexDirection).toBe('row')
      expect(line?.children.at(-1)?.props.key).toBe(key)
      expect(byKey(line, `${key}-label`)).toBeDefined()
    }
    // The hint sits under its label, in the label column.
    expect(parentOf(holderOf(drawn, 'toggle-sort-label'), 'Off sorts by deadline')).toBeDefined()
    // Group by: the label takes the room, the strip sits at the right edge.
    const groupLabel = parentOf(drawn, 'Group by')
    expect(groupLabel?.props.flexGrow).toBe(1)
    expect(groupLabel?.props.width).toBe(0)
    // Pressing the label flips the setting too.
    await ui.press({ key: 'toggle-notify-label' })
    expect(prefsIn().notify).toBe(false)
    expect((await ui.find({ key: 'toggle-notify' }))?.text).toBe('Off')
    await ui.unmount()
  })

  test(`Today and the demo note start on the same edge as the buttons' text (${surface})`, async ($, on) => {
    boot(on)
    const ui: any = await $.ui.mount(pane(surface, 'dock'))
    await ui.press({ key: 'tab-done' })
    const drawn = await ui.drawn()
    const inset = surface === 'desktop' ? 0.5 : 0
    expect(parentOf(drawn, 'Today')?.props.paddingLeft ?? 0).toBe(inset)
    await ui.unmount()
  })

  test(`settings shows Sort by waiting time; on reorders Needs you and persists (${surface})`, async ($, on) => {
    boot(on)
    // Pick a database waits 3 min but is due soon; Fix the push hook waits 12 min with no deadline.
    mem.set('theme:db-pick', { theme: 'Soon', source: 'manual' })
    mem.set('themeDue:Soon', { due: '2026-12-08', source: 'manual' })
    const order = async (ui: any) => (await ui.findAll({ type: 'Button' })).map((x: any) => x.text as string)
      .filter((t: string) => t === 'Pick a database' || t === 'Fix the push hook')
    const ui: any = await $.ui.mount(pane(surface, 'dock'))
    expect(await order(ui)).toEqual(['Pick a database', 'Fix the push hook'])
    await ui.press({ key: 'toggle-settings' })
    const line = await ui.find({ key: 'toggle-sort' })
    expect(line?.props.label).toBe('Sort by waiting time, off')
    expect(line?.text).toContain('Off')
    expect((await ui.find({ type: 'Text', text: 'Off sorts by deadline' }))?.props.dimColor).toBe(true)
    await ui.press({ key: 'toggle-sort' })
    expect(prefsIn().sortBy).toBe('waiting')
    expect((await ui.find({ key: 'toggle-sort' }))?.text).toContain('On')
    await ui.unmount()
    const again: any = await $.ui.mount(pane(surface, 'dock'))
    expect(await order(again)).toEqual(['Fix the push hook', 'Pick a database'])
    expect((await again.find({ key: 'toggle-sort' }))?.props.label).toBe('Sort by waiting time, on')
    await again.press({ key: 'toggle-sort' })
    expect(prefsIn().sortBy).toBe('deadline')
    await again.unmount()
  })

  test(`snooze picks store their ends and move the row to N snoozed (${surface})`, async ($, on) => {
    boot(on)
    const ui: any = await $.ui.mount(pane(surface, 'dock'))
    await reveal(ui, surface, 'snooze-push-fix')
    const sel = await ui.find({ key: 'snooze-push-fix' })
    expect(sel?.type).toBe('Select')
    expect(sel?.props.label).toBe('Snooze')
    expect((sel?.props.options as any[]).map(o => o.label)).toEqual(['30 min', '2 h', 'Until it changes'])
    await reveal(ui, surface, 'snooze-docs')
    expect(await ui.find({ key: 'snooze-docs' })).toBeUndefined()
    await reveal(ui, surface, 'snooze-push-fix')
    await ui.select({ key: 'snooze-push-fix', value: '30m' })
    expect(prefsIn().snoozed).toEqual({ 'push-fix': { until: NOW + 30 * MIN, column: 'needs' } })
    expect((await ui.find({ key: 'tab-needs' }))?.text).toBe('1 Needs you')
    expect(await ui.find({ text: 'Fix the push hook' })).toBeUndefined()
    expect((await ui.find({ key: 'toggle-snoozed' }))?.text).toBe('1 snoozed')
    await ui.press({ key: 'toggle-snoozed' })
    expect(await ui.find({ text: 'Fix the push hook' })).toBeDefined()
    await reveal(ui, surface, 'snooze-push-fix')
    expect(await ui.find({ key: 'snooze-push-fix' })).toBeUndefined()
    await ui.press({ key: 'unsnooze-push-fix' })
    expect(prefsIn().snoozed).toEqual({})
    expect((await ui.find({ key: 'tab-needs' }))?.text).toBe('2 Needs you')
    expect(await ui.find({ key: 'toggle-snoozed' })).toBeUndefined()
    await reveal(ui, surface, 'snooze-push-fix')
    await ui.select({ key: 'snooze-push-fix', value: '2h' })
    await reveal(ui, surface, 'snooze-db-pick')
    await ui.select({ key: 'snooze-db-pick', value: 'change' })
    expect(prefsIn().snoozed).toEqual({
      'push-fix': { until: NOW + 120 * MIN, column: 'needs' },
      'db-pick': { until: 'change', column: 'needs' },
    })
    expect(await ui.find({ type: 'Text', text: 'Nothing needs you right now' })).toBeDefined()
    await ui.unmount()
  })

  test(`a reply finished since review began needs you, with its wrap-up, until Mark done (${surface})`, async ($, on) => {
    boot(on, { ...snapshot, sessions: snapshot.sessions.map(s =>
      s.id === 'done-1' ? { ...s, since: NOW, summary: 'Refactor merged.' } : s) })
    mem.set('prefs', { reviewFrom: NOW - 1 })
    const ui: any = await $.ui.mount(pane(surface, 'dock'))
    expect((await ui.find({ key: 'tab-needs' }))?.text).toBe('3 Needs you')
    expect(await ui.find({ text: 'Refactor merged.' })).toBeDefined()
    await ui.press({ key: 'mark-done-done-1' })
    expect(prefsIn().markedDone).toEqual({ 'done-1': NOW })
    expect((await ui.find({ key: 'tab-needs' }))?.text).toBe('2 Needs you')
    await ui.unmount()
  })

  test(`Clear done hides the Done rows (${surface})`, async ($, on) => {
    boot(on)
    const ui: any = await $.ui.mount(pane(surface, 'dock'))
    await ui.press({ key: 'tab-done' })
    await ui.press({ key: 'clear-done' })
    expect(Object.keys(prefsIn().clearedDone).sort()).toEqual(['done-1', 'done-2', 'done-3', 'done-4', 'mystery'])
    expect(prefsIn().clearedDone['done-2']).toBe(NOW)
    expect((await ui.find({ key: 'tab-done' }))?.text).toBe('Done')
    expect(await ui.find({ text: 'Lint pass' })).toBeUndefined()
    expect(await ui.find({ key: 'clear-done' })).toBeUndefined()
    await ui.unmount()
  })
}

test('desktop: hovering a row shows Snooze and Theme buttons; a press opens a picker that stays put', async ($, on) => {
  boot(on)
  const ui: any = await $.ui.mount(pane('desktop', 'dock'))
  const drawn = await ui.drawn()
  // No Select hides on hover: its list opens outside the row and would lose its anchor.
  expect(byKey(drawn, 'snooze-push-fix')).toBeUndefined()
  expect(byKey(drawn, 'theme-push-fix')).toBeUndefined()
  const box = holderOf(drawn, 'pick-snooze-push-fix')
  expect(box.props.display).toBe('none')
  expect(box.hover).toEqual({ display: 'flex' })
  expect(holderOf(drawn, 'pick-theme-push-fix')).toBe(box)
  expect(byKey(drawn, 'row-push-fix')).toBeDefined()

  await ui.press({ key: 'pick-theme-push-fix' })
  const open = await ui.drawn()
  const sel = holderOf(open, 'theme-push-fix')
  expect(sel.props.display).not.toBe('none')
  expect(sel.hover).toBeUndefined()
  expect(byKey(open, 'cancel-pick-push-fix')).toBeDefined()
  expect(byKey(open, 'pick-theme-push-fix')).toBeUndefined()
  await ui.press({ key: 'cancel-pick-push-fix' })
  expect(await ui.find({ key: 'theme-push-fix' })).toBeUndefined()

  await ui.press({ key: 'pick-snooze-push-fix' })
  expect((await ui.find({ key: 'snooze-push-fix' }))?.type).toBe('Select')
  await ui.press({ key: 'pick-theme-db-pick' }) // one picker open at a time
  expect(await ui.find({ key: 'snooze-push-fix' })).toBeUndefined()
  await ui.select({ key: 'theme-db-pick', value: 'unsorted' })
  expect(await ui.find({ key: 'theme-db-pick' })).toBeUndefined()
  await ui.unmount()

  const term: any = await $.ui.mount(pane('terminal', 'dock'))
  const plain = holderOf(await term.drawn(), 'snooze-push-fix')
  expect(plain.props.display).not.toBe('none')
  expect(plain.hover).toBeUndefined()
  expect(await term.find({ key: 'pick-snooze-push-fix' })).toBeUndefined()
  await term.unmount()
})

test('the tab is per pane state: a remount keeps the picked tab', async ($, on) => {
  boot(on)
  const ui: any = await $.ui.mount(pane('desktop', 'dock'))
  await ui.press({ key: 'tab-done' })
  await ui.unmount()
  const again: any = await $.ui.mount(pane('desktop', 'dock'))
  expect(await again.find({ text: 'Lint pass' })).toBeDefined()
  expect(prefsIn()?.tab).toBeUndefined()
  await again.unmount()
})

test('terminal shows the unknown copy as a footer line; desktop hides it until hover', async ($, on) => {
  boot(on)
  const term: any = await $.ui.mount(pane('terminal', 'dock'))
  expect(await term.find({ type: 'Text', text: UNKNOWN_COPY })).toBeDefined()
  await term.unmount()
  const desk: any = await $.ui.mount(pane('desktop', 'dock'))
  expect(await desk.find({ type: 'Text', text: UNKNOWN_COPY })).toBeUndefined()
  await desk.unmount()
})

test('a dock widened past 100 columns (the app\'s expand button) draws the board; a narrow one the tabs', async ($, on) => {
  boot(on)
  const wide: any = await $.ui.mount(pane('desktop', 'dock', 140))
  expect(await wide.find({ key: 'board-col-needs' })).toBeDefined()
  expect(await wide.find({ key: 'tab-needs' })).toBeUndefined()
  await wide.unmount()
  const narrow: any = await $.ui.mount(pane('desktop', 'dock', 60))
  expect(await narrow.find({ key: 'board-col-needs' })).toBeUndefined()
  await narrow.unmount()
})

test('a wide dock keeps ⋯, the settings panel, the snoozed list and Clear done above and in the board', async ($, on) => {
  boot(on)
  mem.set('prefs', { snoozed: { 'push-fix': { until: 'change', column: 'needs' } } })
  const ui: any = await $.ui.mount(pane('desktop', 'dock', 140))
  expect(await ui.find({ key: 'board-col-needs' })).toBeDefined()
  expect((await ui.find({ key: 'toggle-settings' }))?.text).toBe('⋯')
  // ⋯ sits at the right of the Done heading, not on a row of its own.
  expect(byKey(byKey(await ui.drawn(), 'board-col-done'), 'toggle-settings')).toBeDefined()
  expect(await ui.find({ key: 'tab-needs' })).toBeUndefined()
  expect(await ui.find({ key: 'toggle-notify' })).toBeUndefined()
  await ui.press({ key: 'toggle-settings' })
  for (const k of ['toggle-sort', 'group-status', 'toggle-notify', 'toggle-auto-open']) expect(await ui.find({ key: k })).toBeDefined()
  expect(await ui.find({ key: 'toggle-snoozed' })).toBeDefined()
  expect(await ui.find({ key: 'clear-done' })).toBeDefined()
  await ui.unmount()
})

test('a fallback session takes the deadline of the section it shows under', async ($, on) => {
  boot(on, { ...snapshot, projects: { ...snapshot.projects, 'done-1': { key: 'none', label: 'No folder' } } })
  seedThemes('status')
  mem.set('theme:done-1', { theme: 'jemi', source: 'fallback', attempts: 3 })
  mem.set('themeDue:No folder', { due: '2026-12-20', source: 'manual' })
  const ui: any = await $.ui.mount(pane('desktop', 'dock'))
  await ui.press({ key: 'tab-done' })
  const row = await ui.find({ key: 'row-done-1' })
  expect(JSON.stringify(row)).toContain('due Dec 20')
  await ui.unmount()
})

test('the widget\'s press reopens the pane docked, as the app keeps an open pane\'s seat', async ($, on) => {
  boot(on)
  opens.length = 0
  const ui: any = await $.ui.mount(pane('desktop', 'widget'))
  await ui.press({ key: 'widget-open' })
  expect(opens.map(o => o.closed ? 'close' : o.placement ?? 'dock')).toEqual(['close', 'dock'])
  await ui.unmount()
})

test('the board splits the width equally between its three columns', async ($, on) => {
  boot(on)
  const ui: any = await $.ui.mount(pane('desktop', 'full', 120))
  const drawn = await ui.drawn()
  const grows = ['needs', 'working', 'done'].map(col => byKey(drawn, `board-col-${col}`)?.props.flexGrow)
  expect(grows).toEqual([1, 1, 1])
  await ui.unmount()
})

test('the board and widget leave snoozed sessions out', async ($, on) => {
  boot(on)
  mem.set('prefs', { snoozed: { 'push-fix': { until: 'change', column: 'needs' } } })
  const full: any = await $.ui.mount(pane('terminal', 'full', 120))
  expect(await full.find({ text: 'Fix the push hook' })).toBeUndefined()
  expect(await full.find({ type: 'Text', text: '1 Needs you' })).toBeDefined()
  await full.unmount()
  const widget: any = await $.ui.mount(pane('terminal', 'widget'))
  expect((await widget.find({ key: 'widget-open' }))?.text).toContain('● 1 need you')
  await widget.unmount()
})

test('a cleared Done row comes back once it finishes again', async ($, on) => {
  boot(on, { ...snapshot, sessions: snapshot.sessions.map(s => s.id === 'done-2' ? { ...s, since: NOW + 1 } : s) })
  mem.set('prefs', { clearedDone: { 'done-1': NOW, 'done-2': NOW } })
  const ui: any = await $.ui.mount(pane('terminal', 'dock'))
  expect((await ui.find({ key: 'tab-done' }))?.text).toBe('4 Done')
  await ui.press({ key: 'tab-done' })
  expect(await ui.find({ text: 'Lint pass' })).toBeDefined()
  expect(await ui.find({ text: 'Old refactor' })).toBeUndefined()
  await ui.unmount()
})

test('the terminal says where the session runs on line 3; the desktop draws an icon instead', async ($, on) => {
  boot(on, { ...snapshot, sessions: snapshot.sessions.map(s =>
    s.id === 'docs' ? { ...s, surface: 'vscode' } : s.id === 'tests' ? { ...s, surface: null } : s) })
  const ui: any = await $.ui.mount(pane('terminal', 'dock'))
  expect((await ui.findAll({ type: 'Text', text: 'desktop' })).length).toBe(2)
  await ui.press({ key: 'tab-working' })
  expect((await ui.findAll({ type: 'Text', text: 'VS Code' })).length).toBe(1)
  expect((await ui.findAll({ type: 'Text', text: 'desktop' })).length).toBe(0)
  expect(await ui.find({ type: 'Text', text: /·/ })).toBeUndefined()
  await ui.unmount()
  const app: any = await $.ui.mount(pane('desktop', 'dock'))
  await app.press({ key: 'tab-needs' })
  expect(await app.find({ type: 'Text', text: /^(desktop|terminal)$/ })).toBeUndefined()
  expect((await svgsAlt(app, 'desktop')).length).toBe(2)
  await app.press({ key: 'tab-working' })
  expect(await app.find({ type: 'Text', text: 'VS Code' })).toBeUndefined()
  expect((await svgsAlt(app, 'VS Code')).length).toBe(1)
  await app.unmount()
})

test('long names and questions stay one line, cut with … in a narrow dock', async ($, on) => {
  const long = 'A very long session name that never fits in a narrow dock at all'
  boot(on, { ...snapshot, sessions: snapshot.sessions.map(s => s.id === 'push-fix' ? { ...s, name: long } : s) })
  for (const surface of SURFACES) {
    const ui: any = await $.ui.mount(pane(surface, 'dock', 24))
    const name = (await ui.find({ key: 'open-push-fix' }))?.text as string
    expect(name.endsWith('…')).toBe(true)
    expect([...name].length).toBeLessThan(24)
    expect((await ui.find({ type: 'Text', text: 'Allow git push?' }))?.props.wrap).toBe('truncate-end')
    // Under 40 columns the gauge keeps its number and drops the ring.
    expect(await svgsAlt(ui, 'Waiting')).toEqual([])
    expect(await ui.find({ type: 'Text', text: '12 min' })).toBeDefined()
    await ui.unmount()
  }
})

const HISTORY = 'Desktop history unavailable: showing running sessions only.'

test('no desktop history footer while the app source is ok', async ($, on) => {
  boot(on)
  const ui: any = await $.ui.mount(pane('desktop', 'dock'))
  expect(await ui.find({ text: HISTORY })).toBeUndefined()
  await ui.unmount()
})

test('desktop history footer shows when the app source is unavailable', async ($, on) => {
  boot(on, { ...snapshot, appSource: 'unavailable' })
  const ui: any = await $.ui.mount(pane('desktop', 'dock'))
  expect(await ui.find({ text: HISTORY })).toBeDefined()
  await ui.unmount()
})

test('/inbox opens the dock pane and /inbox board opens it full', async ($, on) => {
  boot(on)
  await $.session.start({ cwd: '/Users/me/code/x', surface: 'desktop', isInteractive: true })
  await $.command.run({ command: 'inbox' } as any)
  await $.command.run({ command: 'inbox', args: 'board' } as any)
  expect(opens.filter(o => !o.closed).map(o => [o.id, o.title, o.placement])).toEqual([
    ['agent-inbox', 'Agent inbox', 'widget'],
    ['agent-inbox', 'Agent inbox', undefined],
    ['agent-inbox', 'Agent inbox', 'full'],
  ])
})

test('/inbox demo swaps in made-up sessions with a demo line; again goes back; picks save nothing', async ($, on) => {
  boot(on)
  await $.session.start({ cwd: '/Users/me/code/x', surface: 'desktop', isInteractive: true })
  const r: any = await $.command.run({ command: 'inbox', args: 'demo' } as any)
  expect(r.text).toBe(DEMO_ON)
  expect(r.isTextDisplayOnly).toBe(true)
  const ui: any = await $.ui.mount(pane('desktop', 'dock'))
  expect(await ui.find({ text: 'Fix the push hook' })).toBeUndefined()
  expect(await ui.find({ text: DEMO_LINE })).toBeDefined()
  // The demo note starts on the same edge as the buttons' text.
  expect(parentOf(await ui.drawn(), DEMO_LINE)?.props.paddingLeft).toBe(0.5)
  expect(statuses.at(-1)).toBe('2 need you')
  await ui.unmount()
  const board: any = await $.ui.mount(pane('desktop', 'full'))
  expect(await board.find({ text: DEMO_LINE })).toBeDefined()
  await board.unmount()
  const ui2: any = await $.ui.mount(pane('desktop', 'dock'))
  // A pick in demo writes nothing to the store.
  const row = (await ui2.drawn())
  const pick = JSON.stringify(row).match(/"pick-theme-(demo-[a-z0-9-]+)"/)
  expect(pick).not.toBeNull()
  await ui2.press({ key: `pick-theme-${pick![1]}` })
  const first = (await ui2.find({ key: `theme-${pick![1]}` }))!.props.options[0].value
  await ui2.select({ key: `theme-${pick![1]}`, value: first })
  expect([...mem.keys()].some(k => k.startsWith('theme:demo-'))).toBe(false)
  // Demo changes apply in this chat only: Thumbnail ideas follows its app section again.
  await ui2.press({ key: 'tab-done' })
  await ui2.press({ key: 'pick-theme-demo-thumbnail-ideas' })
  expect((await ui2.find({ key: 'theme-demo-thumbnail-ideas' }))?.props.value).toBe('theme:Job hunt')
  await ui2.select({ key: 'theme-demo-thumbnail-ideas', value: FOLLOW_APP })
  await ui2.press({ key: 'pick-theme-demo-thumbnail-ideas' })
  expect((await ui2.find({ key: 'theme-demo-thumbnail-ideas' }))?.props.value).toBe('theme:YouTube')
  expect([...mem.keys()].some(k => k.startsWith('theme:demo-') || k.startsWith('themeDue:'))).toBe(false)
  const back: any = await $.command.run({ command: 'inbox', args: 'demo' } as any)
  expect(back.text).toBe(DEMO_OFF)
  expect(await ui2.find({ text: DEMO_LINE })).toBeUndefined()
  expect(await ui2.find({ text: 'Fix the push hook' })).toBeDefined()
  await ui2.unmount()
})

test('/inbox registers with a hint naming every argument, demo included', async ($, on) => {
  boot(on)
  await $.session.start({ cwd: '/Users/me/code/x', surface: 'desktop', isInteractive: true })
  expect(registered.find(r => r.name === 'inbox')?.argumentHint).toBe('board | demo | rules | eval')
})

test('in demo, the settings change this chat only and save nothing', async ($, on) => {
  const clock = boot(on)
  await $.session.start({ cwd: '/Users/me/code/x', surface: 'desktop', isInteractive: true })
  await clock.advance(1)
  // Starting the chat saves when review began; the demo saves nothing after that.
  const saved = JSON.stringify(mem.get('prefs'))
  await $.command.run({ command: 'inbox', args: 'demo' } as any)
  const ui: any = await $.ui.mount(pane('desktop', 'dock'))
  await ui.press({ key: 'toggle-settings' })
  await ui.press({ key: 'group-project' })
  await ui.press({ key: 'toggle-sort' })
  await ui.press({ key: 'toggle-notify' })
  await ui.press({ key: 'toggle-auto-open' })
  expect(JSON.stringify(mem.get('prefs'))).toBe(saved)
  const labelOf = async (k: string) => (await ui.find({ key: k }))?.props.label
  // The demo shows its own choices…
  expect((await ui.find({ key: 'group-project' }))?.props.variant).toBe('secondary')
  expect(await labelOf('toggle-sort')).toBe('Sort by waiting time, on')
  expect(await labelOf('toggle-notify')).toBe('Notify when a session needs you, off')
  expect(await labelOf('toggle-auto-open')).toBe('Open in every chat, off')
  // …and going back shows the real ones again.
  await $.command.run({ command: 'inbox', args: 'demo' } as any)
  expect((await ui.find({ key: 'group-status' }))?.props.variant).toBe('secondary')
  expect(await labelOf('toggle-sort')).toBe('Sort by waiting time, off')
  expect(await labelOf('toggle-notify')).toBe('Notify when a session needs you, on')
  expect(await labelOf('toggle-auto-open')).toBe('Open in every chat, on')
  expect(JSON.stringify(mem.get('prefs'))).toBe(saved)
  await ui.unmount()
})

test('/inbox board reopens the pane full, as the app seats a form only on first show', async ($, on) => {
  boot(on)
  await $.session.start({ cwd: '/Users/me/code/x', surface: 'desktop', isInteractive: true })
  opens.length = 0
  await $.command.run({ command: 'inbox', args: 'board' } as any)
  expect(opens.map(o => o.closed ? 'close' : o.placement ?? 'dock')).toEqual(['close', 'full'])
})

test('a chat opens the inbox as a small widget when it starts', async ($, on) => {
  boot(on)
  await $.session.start({ cwd: '/Users/me/code/x', surface: 'desktop', isInteractive: true })
  expect(opens.map(o => [o.id, o.placement])).toEqual([['agent-inbox', 'widget']])
})

test('no widget at chat start when Open in every chat is off', async ($, on) => {
  boot(on)
  mem.set('prefs', { notify: true, grouping: 'status', snoozed: {}, clearedDone: {}, autoOpen: false })
  await $.session.start({ cwd: '/Users/me/code/x', surface: 'desktop', isInteractive: true })
  expect(opens).toEqual([])
})

test('no second open at chat start when the pane is already open', async ($, on) => {
  boot(on)
  panes = [{ id: 'agent-inbox', title: 'Agent inbox', isShown: true, isFocused: false, isPlaced: true }]
  await $.session.start({ cwd: '/Users/me/code/x', surface: 'desktop', isInteractive: true })
  expect(opens).toEqual([])
})

test('settings toggle Open in every chat', async ($, on) => {
  boot(on)
  const ui: any = await $.ui.mount(pane('desktop', 'dock'))
  await ui.press({ key: 'toggle-settings' })
  const line = await ui.find({ key: 'toggle-auto-open' })
  expect(line?.props.label).toBe('Open in every chat, on')
  expect((await ui.find({ key: 'toggle-auto-open-label' }))?.text).toBe('Open in every chat')
  await ui.press({ key: 'toggle-auto-open' })
  expect((mem.get('prefs') as any).autoOpen).toBe(false)
  expect((await ui.find({ key: 'toggle-auto-open' }))?.text).toContain('Off')
  await ui.unmount()
})

test('pressing the widget opens the full inbox', async ($, on) => {
  boot(on)
  const ui: any = await $.ui.mount(pane('desktop', 'widget'))
  await ui.press({ key: 'widget-open' })
  expect(opens.at(-1)?.placement).toBeUndefined()
  expect(opens.at(-1)?.id).toBe('agent-inbox')
  await ui.unmount()
})

test('a chat start begins review: replies already finished stay Done', async ($, on) => {
  const clock = boot(on)
  await $.session.start({ cwd: '/Users/me/code/x', surface: 'terminal', isInteractive: true })
  await clock.advance(1)
  expect(prefsIn().reviewFrom).toBe(NOW)
  expect(statuses.at(-1)).toBe('2 need you')
})

test('the status badge says N need you, refreshes and clears at 0', async ($, on) => {
  const clock = boot(on)
  await $.session.start({ cwd: '/Users/me/code/x', surface: 'terminal', isInteractive: true })
  await clock.advance(3_000)
  expect(statuses.at(-1)).toBe('2 need you')
  mem.set('snapshot', { ...snapshot, at: NOW + 1, sessions: snapshot.sessions.filter(s => s.column !== 'needs') })
  await clock.advance(3_000)
  expect(statuses.at(-1)).toBeUndefined()
  expect(statuses.length).toBeGreaterThan(1)
})

test('a shown pane writes its heartbeat every 5 s and removes it once gone', async ($, on) => {
  const clock = boot(on)
  await $.session.start({ cwd: '/Users/me/code/x', surface: 'desktop', isInteractive: true })
  await clock.advance(5_000)
  expect(mem.get('panesOpen:me')).toBeUndefined()
  panes = [{ id: 'agent-inbox', title: 'Agent inbox', isShown: true, isFocused: false, isPlaced: true }]
  await clock.advance(5_000)
  expect(mem.get('panesOpen:me')).toBe(NOW + 10_000)
  panes = []
  await clock.advance(5_000)
  expect(mem.get('panesOpen:me')).toBeUndefined()
})

const OPEN_URL = 'claude://claude.ai/epitaxy/local_docs'

/** Seed `docs` with a desktop id, then record process.run argv, copies and toasts. */
function bootOpen(on: any, exitCode: number) {
  boot(on, { ...snapshot, sessions: snapshot.sessions.map(s => s.id === 'docs' ? { ...s, localId: 'local_docs' } : s) })
  const ran: (readonly string[])[] = []
  const copied: string[] = []
  const toasts: string[] = []
  runner = argv => { ran.push(argv); return { exitCode, stdout: '', stderr: '' } }
  on('ui.copy', (_$: any, e: any) => { copied.push(e.text); return { value: { isCopied: true } } })
  on('ui.toast', (_$: any, e: any) => { toasts.push(e.text); return { value: undefined } })
  return { ran, copied, toasts }
}

test('pressing a row name opens the session in the desktop app', async ($, on) => {
  const { ran, copied } = bootOpen(on, 0)
  const ui: any = await $.ui.mount(pane('desktop', 'full'))
  await ui.press({ key: 'open-docs' })
  expect(ran).toEqual([['open', OPEN_URL]])
  expect(copied).toEqual([])
  await ui.unmount()
})

test('a row without a desktop id copies the resume command and toasts', async ($, on) => {
  const { ran, copied, toasts } = bootOpen(on, 0)
  const ui: any = await $.ui.mount(pane('desktop', 'full'))
  await ui.press({ key: 'open-tests' })
  expect(ran).toEqual([])
  expect(copied).toEqual(['claude --resume tests'])
  expect(toasts).toEqual(['Copied resume command'])
  await ui.unmount()
})

test('open exiting non-zero falls back to copying', async ($, on) => {
  const { ran, copied, toasts } = bootOpen(on, 1)
  const ui: any = await $.ui.mount(pane('desktop', 'full'))
  await ui.press({ key: 'open-docs' })
  expect(ran).toEqual([['open', OPEN_URL]])
  expect(copied).toEqual(['claude --resume docs'])
  expect(toasts).toEqual(['Copied resume command'])
  await ui.unmount()
})

test('the badge leaves snoozed sessions out', async ($, on) => {
  const clock = boot(on)
  mem.set('prefs', { snoozed: { 'push-fix': { until: NOW + 60 * MIN, column: 'needs' } } })
  await $.session.start({ cwd: '/Users/me/code/x', surface: 'terminal', isInteractive: true })
  await clock.advance(3_000)
  expect(statuses.at(-1)).toBe('1 need you')
})

test('a prefs write prunes entries of sessions gone from the snapshot', async ($, on) => {
  boot(on)
  mem.set('prefs', { snoozed: { gone: { until: 'change', column: 'needs' } }, clearedDone: { gone: 1, 'done-1': NOW } })
  const ui: any = await $.ui.mount(pane('terminal', 'dock'))
  await ui.press({ key: 'toggle-settings' })
  await ui.press({ key: 'toggle-notify' })
  expect(prefsIn()).toEqual({ notify: false, autoOpen: true, grouping: 'status', sortBy: 'deadline', snoozed: {},
    clearedDone: { 'done-1': NOW }, markedDone: {}, reviewFrom: NOW })
  await ui.unmount()
})

/** Themes over the fixture: Job hunt due in 2 days, Infra (hand-set) due Dec 20, `tests` not sorted yet. */
/** On desktop a picker opens from its hover button; the terminal draws it always. */
async function reveal(ui: any, surface: string, key: string) {
  if (surface !== 'desktop' || (await ui.find({ key }))) return
  if (await ui.find({ key: `pick-${key}` })) await ui.press({ key: `pick-${key}` })
}

function seedThemes(grouping: 'status' | 'theme' = 'theme') {
  mem.set('prefs', { grouping })
  mem.set('theme:push-fix', { theme: 'Job hunt', source: 'auto' })
  mem.set('theme:db-pick', { theme: 'Infra', source: 'manual' })
  mem.set('theme:docs', { theme: 'Job hunt', source: 'auto' })
  mem.set('theme:done-1', { theme: 'alpha', source: 'fallback', attempts: 3 })
  mem.set('themeDue:Job hunt', { due: '2026-09-23', source: 'auto' })
  mem.set('themeDue:Infra', { due: '2026-12-20', source: 'manual' })
}

const FOLLOW_APP = 'follow-app'
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const monthTitle = (m: string) => `${MONTHS[+m.slice(5, 7) - 1]} ${m.slice(0, 4)}`
const DEMO_ON = 'Showing made-up sessions in this chat. Type /inbox demo again to go back.'
const DEMO_OFF = 'Back to your sessions.'
const DEMO_LINE = 'Demo: made-up sessions. Type /inbox demo to go back.'

const newThemeValue = async (ui: any, key: string) =>
  ((await ui.find({ key }))?.props.options as any[]).find(o => o.label === 'New section…')?.value

test('a fallback section follows the folder label as it is now, not as it was stored', async ($, on) => {
  boot(on, { ...snapshot, projects: { ...snapshot.projects, 'done-1': { key: 'none', label: 'No folder' } } })
  seedThemes('theme')
  mem.set('theme:done-1', { theme: 'jemi', source: 'fallback', attempts: 3 })
  const ui: any = await $.ui.mount(pane('desktop', 'full', 160))
  expect(await ui.find({ type: 'Text', text: 'jemi' })).toBeUndefined()
  expect(await ui.find({ text: 'No folder' })).toBeDefined()
  await ui.unmount()
})

for (const surface of SURFACES) {
  test(`every row has a Theme select: current theme, the themes, then New theme… (${surface})`, async ($, on) => {
    boot(on)
    seedThemes('status')
    const ui: any = await $.ui.mount(pane(surface, 'dock'))
    await reveal(ui, surface, 'theme-push-fix')
    const sel = await ui.find({ key: 'theme-push-fix' })
    expect(sel?.type).toBe('Select')
    expect(sel?.props.label).toBe('Section')
    expect(sel?.props.value).toBe('theme:Job hunt')
    expect((sel?.props.options as any[]).map(o => o.label)).toEqual(['alpha', 'Infra', 'Job hunt', 'New section…'])
    await ui.press({ key: 'tab-working' })
    await reveal(ui, surface, 'theme-docs')
    expect((await ui.find({ key: 'theme-docs' }))?.props.value).toBe('theme:Job hunt')
    await reveal(ui, surface, 'theme-tests')
    const unsorted = await ui.find({ key: 'theme-tests' })
    expect(unsorted?.props.value).toBe('unsorted')
    expect((unsorted?.props.options as any[])[0]).toEqual({ value: 'unsorted', label: 'Not sorted yet' })
    await reveal(ui, surface, 'theme-tests')
    await ui.select({ key: 'theme-tests', value: 'unsorted' })
    expect(mem.get('theme:tests')).toBeUndefined()
    expect(await ui.find({ key: 'new-theme-tests' })).toBeUndefined()
    await ui.press({ key: 'tab-done' })
    await reveal(ui, surface, 'theme-done-2')
    expect(await ui.find({ key: 'theme-done-2' })).toBeDefined()
    await ui.press({ key: 'tab-needs' })
    await reveal(ui, surface, 'theme-push-fix')
    await ui.select({ key: 'theme-push-fix', value: 'theme:Infra' })
    expect(mem.get('theme:push-fix')).toEqual({ theme: 'Infra', source: 'manual' })
    await reveal(ui, surface, 'theme-push-fix')
    expect((await ui.find({ key: 'theme-push-fix' }))?.props.value).toBe('theme:Infra')
    await ui.unmount()
  })

  test(`the Theme select also offers sidebar groups no session has yet (${surface})`, async ($, on) => {
    boot(on)
    seedThemes('status')
    mem.set('appGroups', ['YouTube', 'Job hunt'])
    const ui: any = await $.ui.mount(pane(surface, 'dock'))
    await reveal(ui, surface, 'theme-push-fix')
    const sel = await ui.find({ key: 'theme-push-fix' })
    expect((sel?.props.options as any[]).map(o => o.label)).toEqual(['alpha', 'Infra', 'Job hunt', 'YouTube', 'New section…'])
    await ui.unmount()
  })

  test(`a row in an app section can be moved; Follow app section puts it back (${surface})`, async ($, on) => {
    boot(on)
    seedThemes('status')
    mem.set('theme:push-fix', { theme: 'Job hunt', source: 'group' })
    mem.set('appSectionOf', { 'push-fix': 'Job hunt' })
    const ui: any = await $.ui.mount(pane(surface, 'dock'))
    await reveal(ui, surface, 'theme-push-fix')
    const labels = async () => ((await ui.find({ key: 'theme-push-fix' }))?.props.options as any[]).map(o => o.label)
    // Following its app section already: no Follow option.
    expect(await labels()).toEqual(['alpha', 'Infra', 'Job hunt', 'New section…'])
    await ui.select({ key: 'theme-push-fix', value: 'theme:Infra' })
    expect(mem.get('theme:push-fix')).toEqual({ theme: 'Infra', source: 'manual' })
    await reveal(ui, surface, 'theme-push-fix')
    expect(await labels()).toEqual(['alpha', 'Infra', 'Job hunt', 'Follow app section (Job hunt)', 'New section…'])
    await ui.select({ key: 'theme-push-fix', value: FOLLOW_APP })
    expect(mem.get('theme:push-fix')).toEqual({ theme: 'Job hunt', source: 'group' })
    await ui.unmount()
  })

  test(`New theme… swaps in a Theme name input; Enter saves it by hand (${surface})`, async ($, on) => {
    boot(on)
    seedThemes('status')
    const ui: any = await $.ui.mount(pane(surface, 'dock'))
    await reveal(ui, surface, 'theme-push-fix')
    await ui.select({ key: 'theme-push-fix', value: await newThemeValue(ui, 'theme-push-fix') })
    await reveal(ui, surface, 'theme-push-fix')
    expect(await ui.find({ key: 'theme-push-fix' })).toBeUndefined()
    const input = await ui.find({ key: 'new-theme-push-fix' })
    expect(input?.type).toBe('Input')
    expect(input?.props.placeholder).toBe('Section name')
    await ui.input({ key: 'new-theme-push-fix', text: '  Side   project ' })
    expect(mem.get('theme:push-fix')).toEqual({ theme: 'Side project', source: 'manual' })
    expect(await ui.find({ key: 'new-theme-push-fix' })).toBeUndefined()
    await reveal(ui, surface, 'theme-push-fix')
    expect((await ui.find({ key: 'theme-push-fix' }))?.props.value).toBe('theme:Side project')
    // A case variant of an existing theme takes its spelling; an empty name changes nothing.
    await reveal(ui, surface, 'theme-db-pick')
    await ui.select({ key: 'theme-db-pick', value: await newThemeValue(ui, 'theme-db-pick') })
    await ui.input({ key: 'new-theme-db-pick', text: 'job HUNT' })
    expect(mem.get('theme:db-pick')).toEqual({ theme: 'Job hunt', source: 'manual' })
    await reveal(ui, surface, 'theme-db-pick')
    await ui.select({ key: 'theme-db-pick', value: await newThemeValue(ui, 'theme-db-pick') })
    await ui.input({ key: 'new-theme-db-pick', text: '   ' })
    expect(mem.get('theme:db-pick')).toEqual({ theme: 'Job hunt', source: 'manual' })
    await reveal(ui, surface, 'theme-db-pick')
    expect((await ui.find({ key: 'theme-db-pick' }))?.type).toBe('Select')
    await ui.unmount()
  })

  test(`Group by Theme: labels with deadline tags, Not sorted yet, Re-sort all sections (${surface})`, async ($, on) => {
    boot(on)
    seedThemes('theme')
    const ui: any = await $.ui.mount(pane(surface, 'dock'))
    await ui.press({ key: 'toggle-settings' })
    expect((await ui.find({ key: 'group-theme' }))?.props.variant).toBe('secondary')
    const re = await ui.find({ key: 'retheme-all' })
    expect(re?.text).toBe('Re-sort all sections')
    expect(re?.props.plain).toBe(true)
    // Needs you: Job hunt (due soonest) then Infra; the tag sits by the label, not on each row.
    const labels = await sectionLabels(ui, /^(Job hunt|Infra|Not sorted yet)$/)
    expect(labels).toEqual(['Job hunt', 'Infra'])
    const soon = await ui.findAll({ type: 'Text', text: 'due in 2 days' })
    expect(soon.length).toBe(1)
    expect(soon[0].props.color).toBe('error')
    expect((await ui.find({ type: 'Text', text: 'due Dec 20' }))?.props.dimColor).toBe(true)
    await ui.press({ key: 'tab-working' })
    const working = await sectionLabels(ui, /^(Job hunt|Infra|Not sorted yet)$/)
    expect(working).toEqual(['Job hunt', 'Not sorted yet'])
    expect(await ui.find({ key: 'set-deadline:working:Not sorted yet' })).toBeUndefined()
    await ui.press({ key: 'retheme-all' })
    expect(mem.has('theme:push-fix')).toBe(false)
    expect(mem.has('theme:docs')).toBe(false)
    expect(mem.has('theme:done-1')).toBe(false)
    expect(mem.get('theme:db-pick')).toEqual({ theme: 'Infra', source: 'manual' })
    expect(await sectionLabels(ui, /^(Job hunt|Not sorted yet)$/)).toEqual(['Not sorted yet'])
    await ui.press({ key: 'group-status' })
    expect(await ui.find({ key: 'retheme-all' })).toBeUndefined()
    await ui.unmount()
  })

  test(`Set deadline checks the date and saves it by hand; Clear deadline clears it (${surface})`, async ($, on) => {
    boot(on)
    seedThemes('theme')
    const ui: any = await $.ui.mount(pane(surface, 'dock'))
    expect(await ui.find({ key: 'set-deadline:needs:Infra' })).toBeUndefined()
    await ui.press({ key: 'clear-deadline:needs:Infra' })
    expect(mem.get('themeDue:Infra')).toEqual({ cleared: true, source: 'manual' })
    expect(await ui.find({ type: 'Text', text: 'due Dec 20' })).toBeUndefined()
    await ui.press({ key: 'set-deadline:needs:Infra' })
    const input = await ui.find({ key: 'deadline-input' })
    expect(input?.type).toBe('Input')
    expect((await ui.find({ key: 'deadline-save' }))?.text).toBe('Save')
    expect((await ui.find({ key: 'deadline-cancel' }))?.text).toBe('Cancel')
    await ui.input({ key: 'deadline-input', text: 'someday', kind: 'change' })
    await ui.press({ key: 'deadline-save' })
    expect(await ui.find({ type: 'Text', text: 'Use a date like Dec 20.' })).toBeDefined()
    expect(mem.get('themeDue:Infra')).toEqual({ cleared: true, source: 'manual' })
    await ui.input({ key: 'deadline-input', text: 'Dec 20', kind: 'change' })
    await ui.press({ key: 'deadline-save' })
    expect(mem.get('themeDue:Infra')).toEqual({ due: '2026-12-20', source: 'manual' })
    expect(await ui.find({ key: 'deadline-input' })).toBeUndefined()
    expect(await ui.find({ type: 'Text', text: 'Use a date like Dec 20.' })).toBeUndefined()
    expect(await ui.find({ type: 'Text', text: 'due Dec 20' })).toBeDefined()
    // Enter saves too; Cancel leaves the deadline as it was.
    await ui.press({ key: 'clear-deadline:needs:Job hunt' })
    await ui.press({ key: 'set-deadline:needs:Job hunt' })
    await ui.input({ key: 'deadline-input', text: '2026-10-01' })
    expect(mem.get('themeDue:Job hunt')).toEqual({ due: '2026-10-01', source: 'manual' })
    await ui.press({ key: 'clear-deadline:needs:Job hunt' })
    await ui.press({ key: 'set-deadline:needs:Job hunt' })
    await ui.press({ key: 'deadline-cancel' })
    expect(await ui.find({ key: 'deadline-input' })).toBeUndefined()
    expect(mem.get('themeDue:Job hunt')).toEqual({ cleared: true, source: 'manual' })
    await ui.unmount()
  })

  test(`Set deadline opens a month calendar: a day saves it, past days can't be picked, arrows change month (${surface})`, async ($, on) => {
    boot(on)
    seedThemes('theme')
    const ui: any = await $.ui.mount(pane(surface, 'dock'))
    await ui.press({ key: 'clear-deadline:needs:Infra' })
    await ui.press({ key: 'set-deadline:needs:Infra' })
    const today = localDay(NOW)
    const month = today.slice(0, 7)
    expect(await ui.find({ type: 'Text', text: monthTitle(month) })).toBeDefined()
    // Today is marked; a past day is shown but not a button.
    // Every day is a plain button, so the weeks keep one height; today is bold and underlined.
    const todayBtn = await ui.find({ key: `day-${today}` })
    expect(todayBtn?.props.plain).toBe(true)
    expect(JSON.stringify(todayBtn)).toContain('"underline":true')
    const past = `${month}-01` < today ? `${month}-01` : null
    if (past) {
      expect(await ui.find({ key: `day-${past}` })).toBeUndefined()
      expect(JSON.stringify(await ui.find({ key: `past-${past}` }))).toContain('"dimColor":true')
    }
    // A blank line between weeks, so the days read as a grid rather than a block of numbers.
    expect((await ui.find({ key: 'calendar-weeks' }))?.props.rowGap).toBe(1)
    await ui.press({ key: 'month-next' })
    const next = shiftMonth(month, 1)
    expect(await ui.find({ type: 'Text', text: monthTitle(next) })).toBeDefined()
    await ui.press({ key: `day-${next}-15` })
    expect(mem.get('themeDue:Infra')).toEqual({ due: `${next}-15`, source: 'manual' })
    expect(await ui.find({ key: 'month-next' })).toBeUndefined()
    // Reopened, it starts on this month again; back goes to the one before.
    await ui.press({ key: 'clear-deadline:needs:Infra' })
    await ui.press({ key: 'set-deadline:needs:Infra' })
    expect(await ui.find({ type: 'Text', text: monthTitle(month) })).toBeDefined()
    await ui.press({ key: 'month-prev' })
    expect(await ui.find({ type: 'Text', text: monthTitle(shiftMonth(month, -1)) })).toBeDefined()
    await ui.press({ key: 'deadline-cancel' })
    await ui.unmount()
  })

  test(`full: grouped by theme in every column with deadline tags (${surface})`, async ($, on) => {
    boot(on)
    seedThemes('theme')
    const ui: any = await $.ui.mount(pane(surface, 'full', 120))
    const labels = await sectionLabels(ui, /^(Job hunt|Infra|Not sorted yet)$/)
    // Groups keep one order across columns: by deadline, then needs count, then name.
    expect(labels).toEqual(['Job hunt', 'Infra', 'Job hunt', 'Not sorted yet', 'Not sorted yet'])
    expect((await ui.findAll({ type: 'Text', text: 'due in 2 days' })).length).toBe(2)
    expect(await ui.find({ key: 'clear-deadline:working:Job hunt' })).toBeDefined()
    await ui.unmount()
  })
}

test('deadline buttons hide until hover in the desktop app; the terminal shows them and its Theme line', async ($, on) => {
  boot(on)
  seedThemes('theme')
  const ui: any = await $.ui.mount(pane('desktop', 'dock'))
  const drawn = await ui.drawn()
  expect(holderOf(drawn, 'pick-theme-push-fix').props.display).toBe('none')
  const dl = holderOf(drawn, 'clear-deadline:needs:Infra')
  expect(dl.props.display).toBe('none')
  expect(dl.hover).toEqual({ display: 'flex' })
  await ui.press({ key: 'tab-working' })
  expect(holderOf(await ui.drawn(), 'pick-theme-docs').props.display).toBe('none')
  await ui.unmount()
  const term: any = await $.ui.mount(pane('terminal', 'dock'))
  await term.press({ key: 'tab-needs' }) // the tab is this pane's state, kept from the mount above
  const tdrawn = await term.drawn()
  const tbox = holderOf(tdrawn, 'theme-push-fix')
  expect(tbox.props.display).not.toBe('none')
  expect(tbox.hover).toBeUndefined()
  // Its own line, apart from Snooze.
  expect(holderOf(tdrawn, 'snooze-push-fix')).not.toBe(tbox)
  expect(holderOf(tdrawn, 'clear-deadline:needs:Infra').props.display).not.toBe('none')
  await term.unmount()
})

test('/inbox rules creates the rules file from the example once, then only says where it is', async ($, on) => {
  boot(on)
  const files: Record<string, string> = {}
  const written: { path: string; text: string; ifVersion?: number }[] = []
  on('env.get', (_$: any, e: any) => ({ value: e.name === 'HOME' ? '/Users/me' : undefined }))
  on('fs.exists', (_$: any, e: any) => ({ value: e.path in files || e.path.endsWith('/examples/agent-inbox-themes/SKILL.md') }))
  on('fs.read', (_$: any, e: any) =>
    ({ value: e.path.endsWith('/examples/agent-inbox-themes/SKILL.md') ? 'example rules' : files[e.path] ?? '' }))
  on('fs.write', (_$: any, e: any) => {
    written.push({ path: e.path, text: e.text, ifVersion: e.ifVersion })
    if (e.ifVersion === 0 && e.path in files) return { value: { isSet: false, version: 1 } }
    files[e.path] = e.text
    return { value: e.ifVersion !== undefined ? { isSet: true, version: 1 } : undefined }
  })
  const path = '/Users/me/.claude/skills/agent-inbox-themes/SKILL.md'
  const first: any = await $.command.run({ command: 'inbox', args: 'rules' } as any)
  expect(first?.text).toBe('Created your sorting rules at ~/.claude/skills/agent-inbox-themes/SKILL.md. Edit it, then press Re-sort all.')
  expect(written).toEqual([{ path, text: 'example rules', ifVersion: 0 }])
  files[path] = 'my own rules'
  const second: any = await $.command.run({ command: 'inbox', args: 'rules' } as any)
  expect(second?.text).toBe('Your theme rules are at ~/.claude/skills/agent-inbox-themes/SKILL.md.')
  expect(written.length).toBe(1)
  expect(files[path]).toBe('my own rules')
  expect(opens).toEqual([])
})

test('/inbox eval runs the set without and with the example rules, and reports PASS', async ($, on) => {
  boot(on)
  const reads: string[] = []
  const prompts: string[] = []
  on('fs.read', (_$: any, e: any) => {
    reads.push(e.path)
    return { value: '---\nname: x\n---\n- Quick one-off questions go under Learning.' }
  })
  on('model.complete', (_$: any, e: any) => {
    expect(e.model).toBe('haiku')
    prompts.push(e.prompt)
    const c = EVAL_CASES.find(k => e.prompt.includes(`Name: ${k.input.name}\n`))!
    const text = JSON.stringify({ theme: c.expectTheme, due: c.expectDue ?? null })
    return { value: { isAnswered: true, text, usage: { input_tokens: 90, output_tokens: 10, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 } } }
  })
  const r: any = await $.command.run({ command: 'inbox', args: 'eval' } as any)
  expect(reads.length).toBe(1)
  expect(reads[0].endsWith('/examples/agent-inbox-themes/SKILL.md')).toBe(true)
  expect(prompts.length).toBe(40)
  expect(prompts.filter(p => p.includes("User's rules\n- Quick one-off questions go under Learning.")).length).toBe(20)
  expect(prompts.some(p => p.includes('name: x'))).toBe(false)
  expect(r?.isTextDisplayOnly).toBe(true)
  expect(r?.text).toContain('Section accuracy: 100%')
  expect(r?.text).toContain('Tokens: 2,000')
  expect(r?.text.split('\n').at(-1)).toBe('PASS')
  expect(opens).toEqual([])
})

test('/inbox eval says so when the example rules cannot be read', async ($, on) => {
  boot(on)
  on('fs.read', () => { throw new Error('ENOENT') })
  const r: any = await $.command.run({ command: 'inbox', args: 'eval' } as any)
  expect(r?.text).toBe("Couldn't read the example rules at examples/agent-inbox-themes/SKILL.md, so the eval didn't run.")
  expect(opens).toEqual([])
})
