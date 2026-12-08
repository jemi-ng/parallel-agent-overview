import type { BoardSession } from './types'

export type OpenTarget = { kind: 'open'; url: string } | { kind: 'copy'; text: string }

/** Where a row leads: the desktop app's own session link, else the command that resumes it. */
export function openTarget(s: BoardSession): OpenTarget {
  if (s.localId) return { kind: 'open', url: `claude://claude.ai/epitaxy/${s.localId}` }
  return { kind: 'copy', text: `claude --resume ${s.id}` }
}
