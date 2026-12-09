import type { BoardSession, Column } from './types'

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

export function stateLabel(s: BoardSession, now: number): string {
  const mins = Math.max(1, Math.floor((now - s.since) / 60_000))
  const span = mins >= 60 ? `${Math.floor(mins / 60)} h` : `${mins} min`
  if (s.column === 'needs') return `waiting ${span}`
  if (s.column === 'working') return `running ${span}`
  return `finished ${span} ago`
}

/** A row's age at a glance: `1m` under a minute, then `12m`, `2h`, `2d`, each rounded down. */
export function shortAge(since: number, now: number): string {
  const mins = Math.max(1, Math.floor((now - since) / 60_000))
  if (mins < 60) return `${mins}m`
  const hours = Math.floor(mins / 60)
  return hours < 24 ? `${hours}h` : `${Math.floor(hours / 24)}d`
}

const minutesSince = (since: number, now: number) => Math.max(0, Math.floor((now - since) / 60_000))

/** A row's age: `25 min`, `2 h`, `3 d` (each rounded down, never under 1 min); Done adds ` ago`. */
export function ageLabel(since: number, now: number, column: Column): string {
  const mins = Math.max(1, minutesSince(since, now))
  const hours = Math.floor(mins / 60)
  const span = mins < 60 ? `${mins} min` : hours < 24 ? `${hours} h` : `${Math.floor(hours / 24)} d`
  return column === 'done' ? `${span} ago` : span
}

/** `warning` for a wait under 30 min, `error` from 30 min. */
export function waitTone(since: number, now: number): 'warning' | 'error' {
  return minutesSince(since, now) < 30 ? 'warning' : 'error'
}

/** How full the wait ring is: minutes / 60, from 0 to 1. */
export function ringFill(since: number, now: number): number {
  return Math.min(1, minutesSince(since, now) / 60)
}

export function dueLabel(due: string | undefined, now: number): { text: string; isSoon: boolean } | null {
  const m = due && /^(\d{4})-(\d{2})-(\d{2})$/.exec(due)
  if (!m) return null
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])]
  const today = new Date(now)
  // Date.UTC on the local Y/M/D keeps the day difference free of DST offsets.
  const days = Math.round((Date.UTC(y, mo - 1, d) - Date.UTC(today.getFullYear(), today.getMonth(), today.getDate())) / 86_400_000)
  if (days < 0) return { text: 'overdue', isSoon: true }
  if (days === 0) return { text: 'due today', isSoon: true }
  if (days <= 3) return { text: `due in ${days} day${days === 1 ? "" : "s"}`, isSoon: true }
  return { text: `due ${MONTHS[mo - 1]} ${d}`, isSoon: false }
}

export function truncate(text: string, columns: number): string {
  const chars = [...text.replace(/\s*[\r\n]+\s*/g, ' ')]
  if (chars.length <= columns) return chars.join('')
  return chars.slice(0, Math.max(0, columns - 1)).join('') + '…'
}

export function waitingText(s: BoardSession): string | null {
  if (s.column !== 'needs' || !s.waitingFor) return null
  const detail = s.waitingDetail
  if (s.waitingFor === 'permission prompt' && detail) {
    return `Allow ${detail.replace(/^[^:\s]+: /, '')}?`
  }
  if (s.waitingFor === 'input needed' && detail) return `"${detail}"`
  return s.waitingFor
}
