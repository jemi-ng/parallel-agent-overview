/** SVG source strings for the desktop-only Svg element (the same form as PULSE_SVG in row.tsx). */

export const TONE_HEX: Record<'warning' | 'error', string> = { warning: '#d97706', error: '#dc2626' }

const NS = 'xmlns="http://www.w3.org/2000/svg"'
const RING_R = 9
const CIRC = 2 * Math.PI * RING_R

export function dotSvg(hex: string): string {
  return `<svg ${NS} viewBox="0 0 8 8" width="8" height="8"><circle cx="4" cy="4" r="3" fill="${hex}"/></svg>`
}

/** A wait gauge drawn at 14 px (viewBox 22): a faint track and an arc from 12 o'clock, `fill` (0 to 1) of the way round. */
export function ringSvg(fill: number, hex: string): string {
  const track = `<circle cx="11" cy="11" r="${RING_R}" fill="none" stroke="${hex}" stroke-opacity="0.25" stroke-width="2.5"/>`
  const arc = fill > 0
    ? `<circle cx="11" cy="11" r="${RING_R}" fill="none" stroke="${hex}" stroke-width="2.5" stroke-linecap="round"`
      + ` stroke-dasharray="${Math.round(Math.min(1, fill) * CIRC * 10) / 10} ${Math.round(CIRC * 10) / 10}"`
      + ' transform="rotate(-90 11 11)"/>'
    : ''
  return `<svg ${NS} viewBox="0 0 22 22" width="22" height="22">${track}${arc}</svg>`
}

const SURFACE_SHAPES: Record<'desktop' | 'terminal' | 'VS Code' | 'background', string> = {
  desktop: '<rect x="1.5" y="2.5" width="11" height="7.5" rx="1.2"/><path d="M5 12.5h4M7 10v2.5"/>',
  terminal: '<rect x="1.5" y="2" width="11" height="10" rx="1.5"/><path d="M4 5.5l2 1.8-2 1.8M7.5 9.2h2.5"/>',
  'VS Code': '<path d="M5 4L2 7l3 3M9 4l3 3-3 3"/>',
  background: '<circle cx="7" cy="7" r="5"/><path d="M7 4v3l2 1.2"/>',
}

export function surfaceSvg(kind: keyof typeof SURFACE_SHAPES, hex: string): string {
  return `<svg ${NS} viewBox="0 0 14 14" width="14" height="14" fill="none" stroke="${hex}"`
    + ` stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round">${SURFACE_SHAPES[kind]}</svg>`
}

/** A 14x14 outline folder in the project's tint, leading the folder line. */
export function folderSvg(hex: string): string {
  return `<svg ${NS} viewBox="0 0 14 14" width="14" height="14" fill="none" stroke="${hex}"`
    + ' stroke-width="1.2" stroke-linejoin="round"><path d="M1.5 3.5a1 1 0 0 1 1-1h3l1.5 1.5h4.5a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1h-9a1 1 0 0 1-1-1z"/></svg>'
}
