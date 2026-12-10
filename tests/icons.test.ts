import { expect, test } from 'claude-code/testing'
import { dotSvg, folderSvg, surfaceSvg, TONE_HEX } from '../hooks/views/icons'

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
