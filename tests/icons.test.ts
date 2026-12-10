import { expect, test } from 'claude-code/testing'
import { dotSvg, folderSvg, ringSvg, surfaceSvg, TONE_HEX } from '../hooks/views/icons'

test('ringSvg draws an arc in proportion', () => {
  const svg = ringSvg(0.5, '#dc2626')
  expect(svg).toContain('#dc2626')
  const dash = /stroke-dasharray="([\d.]+) /.exec(svg)
  expect(dash?.[1]).toBe((Math.round(Math.PI * 9 * 10) / 10).toString())
})

test('ringSvg(0) draws no arc', () => {
  expect(ringSvg(0, '#dc2626')).not.toContain('stroke-dasharray')
})

test('surfaceSvg differs per kind', () => {
  const kinds = ['desktop', 'terminal', 'VS Code', 'background'] as const
  expect(new Set(kinds.map((k) => surfaceSvg(k, '#888888'))).size).toBe(4)
})

test('dotSvg contains its hex; tones are fixed', () => {
  expect(dotSvg('#d97706')).toContain('#d97706')
  expect(TONE_HEX).toEqual({ warning: '#d97706', error: '#dc2626' })
})

test('folderSvg is a 14px outline in its hex, unlike the surface icons', () => {
  const svg = folderSvg('#ec4899')
  expect(svg).toContain('#ec4899')
  expect(svg).toContain('width="14"')
  for (const k of ['desktop', 'terminal', 'VS Code', 'background'] as const) expect(svg).not.toBe(surfaceSvg(k, '#ec4899'))
})
