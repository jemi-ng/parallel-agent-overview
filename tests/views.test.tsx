import { expect, mock, test } from 'claude-code/testing'
import { NOW, snapshot } from './fixtures/snapshot'
import type { Snapshot } from '../hooks/core/types'

const UNKNOWN_COPY = 'Status unknown: this session started before Agent Inbox was running.'
const SURFACES = ['desktop', 'terminal'] as const

const mem = new Map<string, unknown>()
const statuses: (string | undefined)[] = []
const opens: any[] = []
let runner: (argv: readonly string[]) => { exitCode: number; stdout: string; stderr: string } =
  () => ({ exitCode: 1, stdout: '', stderr: '' })
let panes: { id: string; title: string; isShown: boolean; isFocused: boolean; isPlaced: boolean }[] = []

/** In-memory store beneath the plugin; another session holds the lease, so nothing polls. */
function boot(on: any, seed: Snapshot | null = snapshot) {
  const clock = mock.clock(on, { now: NOW })
  runner = () => ({ exitCode: 1, stdout: '', stderr: '' })
  mem.clear(); statuses.length = 0; opens.length = 0; panes = []
  mem.set('lease', { owner: 'someone-else', until: NOW + 10_000_000 })
  if (seed) mem.set('snapshot', JSON.parse(JSON.stringify(seed)))
  on('store.get', (_$: any, e: any) =>
    e.isVersioned ? { value: { value: mem.get(e.key), version: 1 } } : { value: mem.get(e.key) })
  on('store.set', (_$: any, e: any) => { mem.set(e.key, JSON.parse(JSON.stringify(e.value))); return { value: undefined } })
  on('store.delete', (_$: any, e: any) => { mem.delete(e.key); return { value: undefined } })
  on('store.keys', () => ({ value: [...mem.keys()] }))
  on('session.id', () => ({ value: 'me' }))
  on('session.start', (_$: any, e: any) => ({ cwd: e.cwd }))
  on('command.register', (_$: any, e: any) => ({ value: { command: e.name } }))
  on('ui.open', (_$: any, e: any) => { opens.push(e); return { value: { isPlaced: true } } })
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

for (const surface of SURFACES) {
  test(`dock: sections, counts, quoted questions and Open board (${surface})`, async ($, on) => {
    boot(on)
    const ui: any = await $.ui.mount(pane(surface, 'dock'))
    expect(await ui.find({ text: 'Needs you (2)' })).toBeDefined()
    expect(await ui.find({ text: 'Working (2)' })).toBeDefined()
    expect(await ui.find({ text: 'Done (5)' })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: 'Allow git push?' })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: '"Which database should I use?"' })).toBeDefined()
    expect(await ui.find({ type: 'Button', text: 'Open board' })).toBeDefined()
    // Done rows stay hidden until the section is expanded.
    expect(await ui.find({ text: /Lint pass/ })).toBeUndefined()
    await ui.press({ key: 'toggle-done' })
    expect(await ui.find({ text: /Lint pass/ })).toBeDefined()
    await ui.unmount()
  })

  test(`full: column headers in order with counts; groups in deadline order (${surface})`, async ($, on) => {
    boot(on)
    // A deadline on a beta session moves the beta group first.
    mem.set('theme:tests', { theme: 'Beta work', due: '2026-12-20', source: 'manual' })
    const ui: any = await $.ui.mount(pane(surface, 'full', 120))
    const headers = (await ui.findAll({ type: 'Text', text: /^(Needs you|Working|Done) \(\d+\)$/ })).map((x: any) => x.text)
    expect(headers).toEqual(['Needs you (2)', 'Working (2)', 'Done (5)'])
    const groups = (await ui.findAll({ type: 'Button', text: /^(alpha|beta|gamma) \(\d+\)$/ })).map((x: any) => x.text)
    expect(groups).toEqual(['beta (2)', 'alpha (4)', 'gamma (3)'])
    await ui.unmount()
  })

  test(`full: a collapsed lane shows its count per column (${surface})`, async ($, on) => {
    boot(on)
    const ui: any = await $.ui.mount(pane(surface, 'full', 120))
    // gamma has nothing that needs you, so it starts collapsed: no rows, but its 3 done show as a count.
    expect(await ui.find({ text: /Bump deps/ })).toBeUndefined()
    expect(await ui.find({ type: 'Text', text: '3 done' })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: '0 working' })).toBeUndefined()
    await ui.unmount()
  })

  test(`full: rows don't repeat their lane's project name (${surface})`, async ($, on) => {
    boot(on)
    const ui: any = await $.ui.mount(pane(surface, 'full', 120))
    expect(await ui.find({ text: /Fix the push hook/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: 'beta' })).toBeUndefined()
    await ui.unmount()
  })

  test(`widget: counts only (${surface})`, async ($, on) => {
    boot(on)
    const ui: any = await $.ui.mount(pane(surface, 'widget'))
    expect((await ui.find({ type: 'Text', text: /need you/ }))?.text).toBe('2 need you, 2 working')
    await ui.unmount()
  })

  test(`unknown row shows ? and the exact copy (${surface})`, async ($, on) => {
    boot(on)
    const ui: any = await $.ui.mount(pane(surface, 'dock'))
    await ui.press({ key: 'toggle-done' })
    expect(await ui.find({ type: 'Text', text: '?' })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: UNKNOWN_COPY })).toBeDefined()
    await ui.unmount()
  })

  test(`empty snapshot says how to start (${surface})`, async ($, on) => {
    boot(on, { at: NOW, sessions: [], projects: {} })
    const ui: any = await $.ui.mount(pane(surface, 'dock'))
    expect(await ui.find({ text: 'No sessions running. Start one and it shows up here.' })).toBeDefined()
    await ui.unmount()
  })

  test(`an error line shows above the rows (${surface})`, async ($, on) => {
    boot(on, { ...snapshot, error: "Couldn't refresh sessions. Retrying." })
    const ui: any = await $.ui.mount(pane(surface, 'dock'))
    const all = (await ui.findAll({ type: 'Text' })).map((x: any) => x.text)
    const err = all.indexOf("Couldn't refresh sessions. Retrying.")
    expect(err).toBeGreaterThan(-1)
    expect(err).toBeLessThan(all.indexOf('Needs you (2)'))
    await ui.unmount()
  })
}

test('terminal shows the unknown copy as a footer line; desktop hides it until hover', async ($, on) => {
  boot(on)
  const term: any = await $.ui.mount(pane('terminal', 'dock'))
  expect(await term.find({ type: 'Text', text: UNKNOWN_COPY })).toBeDefined()
  await term.unmount()
  const desk: any = await $.ui.mount(pane('desktop', 'dock'))
  expect(await desk.find({ type: 'Text', text: UNKNOWN_COPY })).toBeUndefined()
  await desk.unmount()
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
  expect(opens.map(o => [o.id, o.title, o.placement])).toEqual([
    ['agent-inbox', 'Agent inbox', undefined],
    ['agent-inbox', 'Agent inbox', 'full'],
  ])
})

test('Open board opens the pane full', async ($, on) => {
  boot(on)
  const ui: any = await $.ui.mount(pane('desktop', 'dock'))
  await ui.press({ key: 'open-board' })
  expect(opens.at(-1)?.placement).toBe('full')
  await ui.unmount()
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
