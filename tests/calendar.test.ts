import { expect, test } from 'claude-code/testing'
import { monthGrid, shiftMonth } from '../hooks/core/themes'

test('monthGrid lays a month out in six Sunday-first weeks, padded with the months around it', () => {
  const g = monthGrid('2026-12')
  expect(g.length).toBe(6)
  expect(g.every(w => w.length === 7)).toBe(true)
  expect(g[0]).toEqual(['2026-11-29', '2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05'])
  expect(g[5]![6]).toBe('2027-01-09')
  expect(monthGrid('2026-02')[0]![0]).toBe('2026-02-01')
})

test('shiftMonth steps across years', () => {
  expect(shiftMonth('2026-12', 1)).toBe('2027-01')
  expect(shiftMonth('2026-01', -1)).toBe('2025-12')
  expect(shiftMonth('2026-05', 0)).toBe('2026-05')
})
