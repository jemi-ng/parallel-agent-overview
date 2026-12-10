import { expect, test } from 'claude-code/testing'
import { DEFAULT_PREFS, applyPrefs, markDone, needsCount, parsePrefs, prunePrefs, surfaceLabel, type Prefs } from '../hooks/core/prefs'
import { updatePrefs } from '../hooks/store'
import type { BoardSession } from '../hooks/core/types'

const s = (id: string, column: BoardSession['column'], extra: Partial<BoardSession> = {}): BoardSession =>
  ({ id, name: id, cwd: '/x', kind: 'interactive', surface: 'desktop', column, isUnknown: false, since: 100, ...extra })
const prefs = (p: Partial<Prefs>): Prefs => ({ ...DEFAULT_PREFS, ...p })
const ids = (xs: BoardSession[]) => xs.map(x => x.id)

test('defaults: notify on, grouped by status, nothing snoozed or cleared', () => {
  expect(DEFAULT_PREFS).toEqual({ notify: true, autoOpen: true, grouping: 'status', sortBy: 'deadline', snoozed: {}, clearedDone: {}, markedDone: {} })
})

test('parsePrefs fills defaults and drops junk; notify stays on unless false', () => {
  expect(parsePrefs(undefined)).toEqual(DEFAULT_PREFS)
  expect(parsePrefs('junk')).toEqual(DEFAULT_PREFS)
  expect(parsePrefs({ notify: false }).notify).toBe(false)
  expect(parsePrefs({ notify: 'no' }).notify).toBe(true)
  expect(parsePrefs({ grouping: 'project' }).grouping).toBe('project')
  expect(parsePrefs({ grouping: 'nonsense' }).grouping).toBe('status')
  expect(parsePrefs({ sortBy: 'waiting' }).sortBy).toBe('waiting')
  expect(parsePrefs({ sortBy: 'nonsense' }).sortBy).toBe('deadline')
  expect(parsePrefs({}).sortBy).toBe('deadline')
  expect(parsePrefs({ snoozed: { a: { until: 5, column: 'needs' }, b: { until: 'x' }, c: null } }).snoozed)
    .toEqual({ a: { until: 5, column: 'needs' } })
  expect(parsePrefs({ clearedDone: { a: 7, b: 'x' } }).clearedDone).toEqual({ a: 7 })
  expect(parsePrefs({ markedDone: { a: 7, b: 'x' } }).markedDone).toEqual({ a: 7 })
  expect(parsePrefs({ reviewFrom: 9 }).reviewFrom).toBe(9)
  expect(parsePrefs({ reviewFrom: 'x' })).not.toHaveProperty('reviewFrom')
})

const cols = (xs: BoardSession[]) => xs.map(x => [x.id, x.column])

test('a reply finished after reviewFrom waits in Needs you until it is marked done', () => {
  const p = prefs({ reviewFrom: 50 })
  expect(cols(applyPrefs([s('a', 'done', { since: 100 })], p, 200).visible)).toEqual([['a', 'needs']])
  expect(cols(applyPrefs([s('a', 'done', { since: 100 })], markDone(s('a', 'done'))(p, 150), 200).visible)).toEqual([['a', 'done']])
  // Older replies, and every reply before the inbox started tracking, stay Done.
  expect(cols(applyPrefs([s('a', 'done', { since: 40 })], p, 200).visible)).toEqual([['a', 'done']])
  expect(cols(applyPrefs([s('a', 'done', { since: 100 })], DEFAULT_PREFS, 200).visible)).toEqual([['a', 'done']])
})

test('a new reply after marking done needs you again; working stays working', () => {
  const p = prefs({ reviewFrom: 50, markedDone: { a: 150 } })
  expect(cols(applyPrefs([s('a', 'working', { since: 160 })], p, 200).visible)).toEqual([['a', 'working']])
  expect(cols(applyPrefs([s('a', 'done', { since: 170 })], p, 200).visible)).toEqual([['a', 'needs']])
})

test('marking a Needs you row done moves it to Done until its state changes', () => {
  const p = prefs({ reviewFrom: 50, markedDone: { a: 150 } })
  expect(cols(applyPrefs([s('a', 'needs', { since: 120, waitingFor: 'input needed' })], p, 200).visible)).toEqual([['a', 'done']])
  expect(cols(applyPrefs([s('a', 'needs', { since: 180 })], p, 200).visible)).toEqual([['a', 'needs']])
})

test('the badge counts replies waiting for review', () => {
  const p = prefs({ reviewFrom: 50 })
  expect(needsCount([s('a', 'done', { since: 100 }), s('b', 'done', { since: 10 })], p, 200)).toBe(1)
})

test('a timed snooze hides the session until its time, then it is visible again', () => {
  const list = [s('a', 'needs'), s('b', 'needs')]
  const p = prefs({ snoozed: { a: { until: 1000, column: 'needs' } } })
  const before = applyPrefs(list, p, 999)
  expect(ids(before.visible)).toEqual(['b'])
  expect(ids(before.snoozed)).toEqual(['a'])
  const after = applyPrefs(list, p, 1000)
  expect(ids(after.visible)).toEqual(['a', 'b'])
  expect(after.snoozed).toEqual([])
})

test('snooze until it changes ends when the column differs from the stored one', () => {
  const p = prefs({ snoozed: { a: { until: 'change', column: 'needs' } } })
  expect(ids(applyPrefs([s('a', 'needs')], p, 1e15).snoozed)).toEqual(['a'])
  expect(ids(applyPrefs([s('a', 'working')], p, 0).visible)).toEqual(['a'])
})

test('clear done hides a Done row until its since is newer than the stored time', () => {
  const p = prefs({ clearedDone: { a: 500 } })
  expect(ids(applyPrefs([s('a', 'done', { since: 400 })], p, 600).visible)).toEqual([])
  expect(ids(applyPrefs([s('a', 'done', { since: 500 })], p, 600).visible)).toEqual([])
  expect(ids(applyPrefs([s('a', 'done', { since: 501 })], p, 600).visible)).toEqual(['a'])
  // Only Done rows are cleared: the same id in another column shows.
  expect(ids(applyPrefs([s('a', 'working', { since: 400 })], p, 600).visible)).toEqual(['a'])
})

test('the badge count skips snoozed sessions', () => {
  const list = [s('a', 'needs'), s('b', 'needs'), s('c', 'working')]
  expect(needsCount(list, DEFAULT_PREFS, 0)).toBe(2)
  expect(needsCount(list, prefs({ snoozed: { a: { until: 'change', column: 'needs' } } }), 0)).toBe(1)
})

test('prunePrefs drops entries of sessions gone from the snapshot and ended snoozes', () => {
  const p = prefs({
    notify: false,
    snoozed: { a: { until: 'change', column: 'needs' }, gone: { until: 9e15, column: 'needs' },
      ended: { until: 10, column: 'needs' }, moved: { until: 'change', column: 'needs' } },
    clearedDone: { a: 1, gone: 1 },
    markedDone: { a: 1, gone: 1 },
    reviewFrom: 3,
  })
  const out = prunePrefs(p, [s('a', 'needs'), s('ended', 'needs'), s('moved', 'working')], 20)
  expect(out).toEqual(prefs({ notify: false, snoozed: { a: { until: 'change', column: 'needs' } }, clearedDone: { a: 1 },
    markedDone: { a: 1 }, reviewFrom: 3 }))
})

test('surfaceLabel names where it runs; background wins; unknown draws nothing', () => {
  expect(surfaceLabel(s('a', 'needs', { surface: 'desktop' }))).toBe('desktop')
  expect(surfaceLabel(s('a', 'needs', { surface: 'terminal' }))).toBe('terminal')
  expect(surfaceLabel(s('a', 'needs', { surface: 'vscode' }))).toBe('VS Code')
  expect(surfaceLabel(s('a', 'needs', { kind: 'background', surface: 'terminal' }))).toBe('background')
  expect(surfaceLabel(s('a', 'needs', { surface: null }))).toBeNull()
  expect(surfaceLabel(s('a', 'needs', { surface: 'mobile' }))).toBeNull()
})

/** A store where another pane writes `prefs` between our read and our first write. */
function racyStore(initial: unknown) {
  const mem = new Map<string, { value: unknown; version: number }>([['prefs', { value: initial, version: 1 }],
    ['snapshot', { value: { at: 0, projects: {}, sessions: [s('a', 'needs')] }, version: 1 }]])
  let races = 1
  return {
    mem,
    $: { store: {
      get: async (k: string, o?: any) => o?.isVersioned
        ? { value: mem.get(k)?.value, version: mem.get(k)?.version ?? 0 } : mem.get(k)?.value,
      set: async (k: string, v: any, o?: any) => {
        const h = mem.get(k)
        if (races-- > 0) mem.set(k, { value: { ...(h?.value as any), notify: false }, version: (h?.version ?? 0) + 1 })
        const cur = mem.get(k)
        if (o && (cur?.version ?? 0) !== o.ifVersion) return { isSet: false, version: cur?.version ?? 0 }
        mem.set(k, { value: JSON.parse(JSON.stringify(v)), version: (cur?.version ?? 0) + 1 })
        return o ? { isSet: true, version: (cur?.version ?? 0) + 1 } : undefined
      },
    } },
  }
}

test("updatePrefs retries on a version clash and keeps the other writer's change", async () => {
  const { $, mem } = racyStore({ notify: true, grouping: 'status' })
  const out = await updatePrefs($, 0, p => ({ ...p, grouping: 'project' }))
  expect(out).toEqual(prefs({ notify: false, grouping: 'project' }))
  expect(mem.get('prefs')?.value).toEqual(out)
})
