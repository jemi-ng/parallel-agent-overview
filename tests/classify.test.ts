import { expect, test } from 'claude-code/testing'
import { classifyPending, ensureRules, rethemeAll } from '../hooks/themes'
import { readDues } from '../hooks/store'
import { localDay, stripFrontmatter } from '../hooks/core/themes'
import type { BoardSession, Snapshot } from '../hooks/core/types'

const HOME = '/Users/me'
const RULES = `${HOME}/.claude/skills/agent-inbox-themes/SKILL.md`
const EXAMPLE = '/plugin/examples/agent-inbox-themes/SKILL.md'

const mem = new Map<string, { value: unknown; version: number }>()
let ver = 0
let files: Record<string, string> = {}
let prompts: string[] = []
let replies: ({ isAnswered: true; text: string } | { isAnswered: false; reason: 'api-error' } | 'throw')[] = []
const writes: { path: string; text: string; ifVersion?: number }[] = []

/** A bare `$` over an in-memory store, files and a scripted model. */
function fake() {
  mem.clear(); files = {}; prompts = []; replies = []; writes.length = 0
  return {
    store: {
      get: async (k: string, o?: any) => o?.isVersioned
        ? { value: mem.get(k)?.value, version: mem.get(k)?.version ?? 0 } : mem.get(k)?.value,
      set: async (k: string, v: unknown, o?: any) => {
        const h = mem.get(k)
        if (o && (h?.version ?? 0) !== o.ifVersion) return { isSet: false, version: h?.version ?? 0 }
        mem.set(k, { value: JSON.parse(JSON.stringify(v)), version: ++ver })
        return o ? { isSet: true, version: ver } : undefined
      },
      delete: async (k: string, o?: { ifVersion: number }) => {
        const h = mem.get(k)
        if (o && (h?.version ?? 0) !== o.ifVersion) return { isDeleted: false, version: h?.version ?? 0 }
        mem.delete(k)
        return o ? { isDeleted: true, version: 0 } : undefined
      },
      keys: async () => [...mem.keys()],
    },
    env: { get: async (n: string) => (n === 'HOME' ? HOME : null) },
    fs: {
      exists: async (p: string) => p in files,
      read: async (p: string) => { if (!(p in files)) throw new Error('ENOENT'); return files[p] },
      write: async (p: string, text: string, o?: any) => {
        writes.push({ path: p, text, ifVersion: o?.ifVersion })
        if (o?.ifVersion === 0 && p in files) return { isSet: false, version: 1 }
        files[p] = text
        return o ? { isSet: true, version: 1 } : undefined
      },
    },
    plugin: { root: '/plugin' },
    model: {
      complete: async (req: { model: string; prompt: string }) => {
        expect(req.model).toBe('haiku')
        prompts.push(req.prompt)
        const r = replies.shift() ?? { isAnswered: true, text: '{"theme": "Misc", "due": null}' }
        if (r === 'throw') throw new Error('blocked')
        return r
      },
    },
  }
}

const get = (k: string) => mem.get(k)?.value
const put = (k: string, v: unknown) => mem.set(k, { value: v, version: ++ver })

const s = (id: string, o: Partial<BoardSession> = {}): BoardSession => ({
  id, name: id, cwd: '/Users/me/code/alpha', kind: 'interactive', surface: 'terminal',
  column: 'working', isUnknown: false, since: 1, ...o,
})
const snap = (sessions: BoardSession[]): Snapshot => ({
  at: 1, sessions, projects: Object.fromEntries(sessions.map(x => [x.id, { key: x.cwd, label: x.cwd.split('/').pop()! }])),
})
const TODAY = '2026-12-09'

test('an unthemed session gets one haiku call and an auto theme', async () => {
  const $ = fake()
  replies = [{ isAnswered: true, text: '{"theme": "Job hunt", "due": null}' }]
  await classifyPending($, snap([s('a', { name: 'Grab CV', firstPrompt: 'Polish my CV' })]), TODAY)
  expect(prompts.length).toBe(1)
  expect(prompts[0]).toContain('Name: Grab CV')
  expect(prompts[0]).toContain('Project: alpha')
  expect(prompts[0]).toContain('First prompt: Polish my CV')
  expect(prompts[0]).toContain(`today is ${TODAY}`)
  expect(get('theme:a')).toEqual({ theme: 'Job hunt', source: 'auto' })
})

test('a themed session is not classified again; a manual one never is', async () => {
  const $ = fake()
  put('theme:a', { theme: 'Job hunt', source: 'auto' })
  put('theme:b', { theme: 'Mine', source: 'manual' })
  await classifyPending($, snap([s('a'), s('b')]), TODAY)
  expect(prompts).toEqual([])
  expect(get('theme:b')).toEqual({ theme: 'Mine', source: 'manual' })
})

test('the prompt lists the distinct current themes, manual ones included', async () => {
  const $ = fake()
  put('theme:a', { theme: 'Job hunt', source: 'auto' })
  put('theme:b', { theme: 'YouTube', source: 'manual' })
  put('theme:c', { theme: 'Job hunt', source: 'auto' })
  await classifyPending($, snap([s('a'), s('b'), s('c'), s('d')]), TODAY)
  expect(prompts.length).toBe(1)
  expect(prompts[0]!.match(/- Job hunt/g)?.length).toBe(1)
  expect(prompts[0]).toContain('- YouTube')
})

test('at most 5 sessions per poll; a theme coined early is offered to the next', async () => {
  const $ = fake()
  replies = [{ isAnswered: true, text: '{"theme": "Fresh one"}' }]
  await classifyPending($, snap(['1', '2', '3', '4', '5', '6', '7'].map(id => s(id))), TODAY)
  expect(prompts.length).toBe(5)
  expect(prompts[1]).toContain('- Fresh one')
  expect(get('theme:6')).toBeUndefined()
  await classifyPending($, snap(['1', '2', '3', '4', '5', '6', '7'].map(id => s(id))), TODAY)
  expect(prompts.length).toBe(7)
})

test('an extracted due date sets the theme deadline only when none was set by hand', async () => {
  const $ = fake()
  replies = [
    { isAnswered: true, text: '{"theme": "Job hunt", "due": "2027-01-15"}' },
    { isAnswered: true, text: '{"theme": "Taxes", "due": "2027-04-01"}' },
    { isAnswered: true, text: '{"theme": "Trip", "due": "2027-02-01"}' },
  ]
  put('themeDue:Taxes', { due: '2027-03-01', source: 'manual' })
  put('themeDue:Trip', { cleared: true, source: 'manual' })
  await classifyPending($, snap([s('a'), s('b'), s('c')]), TODAY)
  expect(get('themeDue:Job hunt')).toEqual({ due: '2027-01-15', source: 'auto' })
  expect(get('themeDue:Taxes')).toEqual({ due: '2027-03-01', source: 'manual' })
  expect(get('themeDue:Trip')).toEqual({ cleared: true, source: 'manual' })
})

test('an auto deadline keeps the sooner of two extracted dates', async () => {
  const $ = fake()
  put('themeDue:Job hunt', { due: '2027-01-15', source: 'auto' })
  replies = [
    { isAnswered: true, text: '{"theme": "Job hunt", "due": "2027-02-01"}' },
    { isAnswered: true, text: '{"theme": "Job hunt", "due": "2027-01-10"}' },
  ]
  await classifyPending($, snap([s('a'), s('b')]), TODAY)
  expect(get('themeDue:Job hunt')).toEqual({ due: '2027-01-10', source: 'auto' })
})

test('the rules file reaches the prompt without its frontmatter; missing means no rules', async () => {
  const $ = fake()
  await classifyPending($, snap([s('a')]), TODAY)
  expect(prompts[0]).not.toContain("User's rules")
  files[RULES] = '---\nname: agent-inbox-themes\ndescription: x\n---\n\nAnything about Grab → Job hunt\n'
  await classifyPending($, snap([s('a'), s('b')]), TODAY)
  expect(prompts[1]).toContain("User's rules\nAnything about Grab → Job hunt")
  expect(prompts[1]).not.toContain('name: agent-inbox-themes')
})

test('a model failure falls back to the project label, retried up to 3 times', async () => {
  const $ = fake()
  const one = snap([s('a', { cwd: '/Users/me/code/beta' })])
  replies = [{ isAnswered: false, reason: 'api-error' }, 'throw', { isAnswered: true, text: 'no json here' }]
  await classifyPending($, one, TODAY)
  expect(get('theme:a')).toEqual({ theme: 'beta', source: 'fallback', attempts: 1 })
  await classifyPending($, one, TODAY)
  expect(get('theme:a')).toEqual({ theme: 'beta', source: 'fallback', attempts: 2 })
  await classifyPending($, one, TODAY)
  expect(get('theme:a')).toEqual({ theme: 'beta', source: 'fallback', attempts: 3 })
  await classifyPending($, one, TODAY)
  expect(prompts.length).toBe(3)
})

test('an unclear session goes under its project at once, with no retries', async () => {
  const $ = fake()
  replies = [{ isAnswered: true, text: '{"theme": null, "due": null}' }]
  const temp = s('t', { name: 't-50', cwd: '/private/var/folders/ab/cd/T' })
  await classifyPending($, { ...snap([temp]), projects: { t: { key: 'none', label: 'No folder' } } }, TODAY)
  expect(get('theme:t')).toEqual({ theme: 'No folder', source: 'fallback', attempts: 3 })
  await classifyPending($, { ...snap([temp]), projects: { t: { key: 'none', label: 'No folder' } } }, TODAY)
  expect(prompts.length).toBe(1)
})

test('a fallback that later succeeds becomes auto; No folder is passed as is', async () => {
  const $ = fake()
  put('theme:a', { theme: 'No folder', source: 'fallback', attempts: 1 })
  const scratch = { ...snap([s('a')]), projects: { a: { key: 'none', label: 'No folder' } } }
  replies = [{ isAnswered: true, text: '{"theme": "Ideas"}' }]
  await classifyPending($, scratch, TODAY)
  expect(prompts[0]).toContain('Project: No folder')
  expect(get('theme:a')).toEqual({ theme: 'Ideas', source: 'auto' })
})

test('a theme set by hand while the model answers is kept', async () => {
  const $: any = fake()
  const complete = $.model.complete
  $.model.complete = async (req: any) => { put('theme:a', { theme: 'Mine', source: 'manual' }); return complete(req) }
  await classifyPending($, snap([s('a')]), TODAY)
  expect(get('theme:a')).toEqual({ theme: 'Mine', source: 'manual' })
})

const GROUPS = { names: ['Job hunt', 'YouTube'], byLocalId: { local_a: 'Job hunt', local_b: 'YouTube' } }

test('a chat in a sidebar group takes that group as its theme, with no model call', async () => {
  const $ = fake()
  put('theme:b', { theme: 'Old', source: 'auto' })
  await classifyPending($, snap([s('a', { localId: 'local_a' }), s('b', { localId: 'local_b' })]), TODAY, GROUPS)
  expect(prompts).toEqual([])
  expect(get('theme:a')).toEqual({ theme: 'Job hunt', source: 'group' })
  expect(get('theme:b')).toEqual({ theme: 'YouTube', source: 'group' })
  expect(get('appGroups')).toEqual(['Job hunt', 'YouTube'])
  expect(get('appSectionOf')).toEqual({ a: 'Job hunt', b: 'YouTube' })
})

test('a section picked in the inbox wins over the app section', async () => {
  const $ = fake()
  put('theme:a', { theme: 'Mine', source: 'manual' })
  await classifyPending($, snap([s('a', { localId: 'local_a' })]), TODAY, GROUPS)
  expect(get('theme:a')).toEqual({ theme: 'Mine', source: 'manual' })
  expect(get('appSectionOf')).toEqual({ a: 'Job hunt' })
})

test('moving a chat to another group follows it; leaving every group sorts it again', async () => {
  const $ = fake()
  put('theme:a', { theme: 'YouTube', source: 'group' })
  put('theme:c', { theme: 'YouTube', source: 'group' })
  replies = [{ isAnswered: true, text: '{"theme": "YouTube", "due": null}' }]
  await classifyPending($, snap([s('a', { localId: 'local_a' }), s('c', { localId: 'local_c' })]), TODAY, GROUPS)
  expect(get('theme:a')).toEqual({ theme: 'Job hunt', source: 'group' })
  expect(get('theme:c')).toEqual({ theme: 'YouTube', source: 'auto' })
})

test('ungrouped chats are offered the sidebar group names first', async () => {
  const $ = fake()
  put('theme:z', { theme: 'Infra', source: 'auto' })
  await classifyPending($, snap([s('d')]), TODAY, GROUPS)
  expect(prompts.length).toBe(1)
  const at = (t: string) => prompts[0]!.indexOf(`- ${t}`)
  expect(at('Job hunt')).toBeGreaterThan(-1)
  expect(at('Job hunt')).toBeLessThan(at('YouTube'))
  expect(at('YouTube')).toBeLessThan(at('Infra'))
})

test('readDues gives each session its theme deadline; a cleared one gives none', async () => {
  const $ = fake()
  put('theme:a', { theme: 'Job hunt', source: 'auto' })
  put('theme:b', { theme: 'Trip', source: 'manual' })
  put('theme:c', { theme: 'Misc', source: 'auto' })
  put('themeDue:Job hunt', { due: '2027-01-15', source: 'auto' })
  put('themeDue:Trip', { cleared: true, source: 'manual' })
  expect(await readDues($)).toEqual({ a: '2027-01-15' })
})

test('Re-theme all drops every theme but the hand-set ones', async () => {
  const $ = fake()
  put('theme:a', { theme: 'Job hunt', source: 'auto' })
  put('theme:b', { theme: 'Mine', source: 'manual' })
  put('theme:c', { theme: 'beta', source: 'fallback', attempts: 3 })
  put('themeDue:Job hunt', { due: '2027-01-15', source: 'auto' })
  await rethemeAll($)
  expect([...mem.keys()].sort()).toEqual(['theme:b', 'themeDue:Job hunt'])
})

test('Re-sort all keeps a hand pick made while it runs', async () => {
  const $ = fake()
  put('theme:a', { theme: 'Job hunt', source: 'auto' })
  const get = $.store.get
  // Another pane picks a section by hand right after Re-sort all reads theme:a.
  $.store.get = async (k: string, o?: any) => {
    const r = await get(k, o)
    if (k === 'theme:a' && o?.isVersioned) put('theme:a', { theme: 'Mine', source: 'manual' })
    return r
  }
  await rethemeAll($)
  expect((mem.get('theme:a') as any)?.value).toEqual({ theme: 'Mine', source: 'manual' })
})

test('/inbox rules copies the example when missing and never overwrites', async () => {
  const $ = fake()
  files[EXAMPLE] = '---\nname: agent-inbox-themes\n---\nrules'
  expect(await ensureRules($)).toBe(
    'Created your sorting rules at ~/.claude/skills/agent-inbox-themes/SKILL.md. Edit it, then press Re-sort all.')
  expect(files[RULES]).toBe(files[EXAMPLE])
  expect(writes).toEqual([{ path: RULES, text: files[EXAMPLE], ifVersion: 0 }])
  files[RULES] = 'mine'
  expect(await ensureRules($)).toBe('Your theme rules are at ~/.claude/skills/agent-inbox-themes/SKILL.md.')
  expect(files[RULES]).toBe('mine')
  expect(writes.length).toBe(1)
})

test('stripFrontmatter drops a leading YAML block only', () => {
  expect(stripFrontmatter('---\nname: x\n---\n\nbody\n')).toBe('body')
  expect(stripFrontmatter('body --- here')).toBe('body --- here')
  expect(stripFrontmatter('---\nunclosed')).toBe('---\nunclosed')
})

test('localDay is the local calendar date', () => {
  const d = new Date(2026, 11, 9, 23, 30)
  expect(localDay(d.getTime())).toBe('2026-12-09')
})

test('folder fallbacks are never offered as themes, stored or just made', async () => {
  const $ = fake()
  put('theme:a', { theme: 'No folder', source: 'fallback', attempts: 3 })
  put('theme:b', { theme: 'Job hunt', source: 'auto' })
  replies = [{ isAnswered: true, text: '{"theme": null}' }]
  await classifyPending($, snap([s('a'), s('b'), s('c', { cwd: '/Users/me/code/gamma' }), s('d')]), TODAY)
  expect(prompts.length).toBe(2)
  expect(prompts[0]).not.toContain('- No folder')
  expect(prompts[1]).not.toContain('- gamma')
  expect(prompts[1]).toContain('- Job hunt')
})
