import { expect, mock, test } from 'claude-code/testing'
import type { SessionRecord } from '../hooks/core/types'

let gate: Promise<void>
let release: () => void = () => {}
const settle = () => new Promise(r => setTimeout(r, 20))
const mem = new Map<string, unknown>()

/** Boots a session with an in-memory store and clock; bottom hooks answer tool calls and prompts. */
async function boot($: any, on: any, surface: string | null = 'terminal') {
  const clock = mock.clock(on, { now: 1000 })
  mem.clear()
  on('store.get', (_$: any, e: any) => ({ value: mem.get(e.key) }))
  on('store.set', (_$: any, e: any) => { mem.set(e.key, JSON.parse(JSON.stringify(e.value))); return { value: undefined } })
  on('store.keys', () => ({ value: [...mem.keys()] }))
  on('tool.call', () => ({ result: 'ok' }))
  gate = new Promise<void>(r => { release = r })
  on('tool.run', async () => { await gate; return { result: 'ok' } })
  on('prompt.submit', () => ({ text: 'ok' }))
  on('session.start', (_$: any, e: any) => ({ cwd: e.cwd }))
  on('session.id', () => ({ value: 'sess-1' }))
  on('session.state', (_$: any, e: any) => ({ status: e.status }))
  on('turn.complete', (_$: any, e: any) => ({ text: e.answer }))
  await $.session.start({ cwd: '/Users/me/code/x', surface, isInteractive: surface === 'terminal' })
  return clock
}

async function rec(_$: any): Promise<SessionRecord> {
  const keys = [...mem.keys()].filter(k => k.startsWith('rec:'))
  expect(keys.length).toBe(1)
  return mem.get(keys[0]!) as SessionRecord
}

test('session.start writes an idle record with the surface', async ($, on) => {
  await boot($, on, 'desktop')
  const r = await rec($)
  expect(r.status).toBe('idle')
  expect(r.surface).toBe('desktop')
  expect(r.sessionId).toBe('sess-1')
  expect(r.stateSince).toBe(1000)
})

test('desktop session with null surface is stored as null', async ($, on) => {
  await boot($, on, null)
  expect((await rec($)).surface).toBe(null)
})

test('waiting after a Bash call records the command', async ($, on) => {
  await boot($, on)
  const call = $.tool.call({ tool: 'Bash', command: 'git push' })
  await settle()
  await $.session.state({ status: 'waiting', waitingFor: 'permission prompt' })
  const r = await rec($)
  release(); await call
  expect(r.status).toBe('waiting')
  expect(r.waitingFor).toBe('permission prompt')
  expect(r.waitingDetail).toBe('Bash: git push')
})

test('AskUserQuestion detail is the question text', async ($, on) => {
  await boot($, on)
  const call = $.tool.call({ tool: 'AskUserQuestion', questions: [{ question: 'Which grouping?', header: 'g', options: [], multiSelect: false }] })
  await settle()
  await $.session.state({ status: 'waiting', waitingFor: 'input needed' })
  expect((await rec($)).waitingDetail).toBe('Which grouping?')
  release(); await call
})

test('detail is the most recent unfinished call', async ($, on) => {
  await boot($, on)
  const a = $.tool.call({ tool: 'Bash', command: 'ls' })
  await settle()
  const b = $.tool.call({ tool: 'Bash', command: 'rm x' })
  await settle()
  await $.session.state({ status: 'waiting', waitingFor: 'permission prompt' })
  expect((await rec($)).waitingDetail).toBe('Bash: rm x')
  release(); await a; await b
})

test('leaving waiting clears detail; stateSince moves only on status change', async ($, on) => {
  const clock = await boot($, on)
  const call = $.tool.call({ tool: 'Bash', command: 'git push' })
  await settle()
  await clock.advance(500)
  await $.session.state({ status: 'waiting', waitingFor: 'permission prompt' })
  expect((await rec($)).stateSince).toBe(1500)
  await clock.advance(500)
  await $.session.state({ status: 'waiting', waitingFor: 'dialog open' })
  let r = await rec($)
  expect(r.stateSince).toBe(1500)
  expect(r.updatedAt).toBe(2000)
  await clock.advance(500)
  await $.session.state({ status: 'busy' })
  r = await rec($)
  expect(r.waitingDetail).toBeUndefined()
  expect(r.waitingFor).toBeUndefined()
  expect(r.stateSince).toBe(2500)
  release(); await call
})

test('turn.complete sets lastTurnCompletedAt', async ($, on) => {
  const clock = await boot($, on)
  await clock.advance(700)
  await $.turn.complete({ answer: 'done', durationMs: 5, isAborted: false, turnId: 'u1', reason: 'answer' })
  expect((await rec($)).lastTurnCompletedAt).toBe(1700)
})

test('first prompt is kept (500 chars); later prompts do not replace it', async ($, on) => {
  await boot($, on)
  await $.prompt.submit({ text: 'a'.repeat(600), wait: false, origin: 'user' })
  await $.prompt.submit({ text: 'second', wait: false, origin: 'user' })
  expect((await rec($)).firstPrompt).toBe('a'.repeat(500))
})

test('waitingDetail is capped at 200 chars', async ($, on) => {
  await boot($, on)
  const call = $.tool.call({ tool: 'Bash', command: 'x'.repeat(400) })
  await settle()
  await $.session.state({ status: 'waiting', waitingFor: 'permission prompt' })
  expect(((await rec($)).waitingDetail ?? '').length).toBe(200)
  release(); await call
})
