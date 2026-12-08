/** One entry of `claude agents --json`. Background entries may carry only `state`. */
export type AgentEntry = {
  pid?: number
  cwd: string
  kind: 'interactive' | 'background'
  startedAt: number
  sessionId: string
  name: string
  status?: 'busy' | 'idle'
  state?: string
}

/** What the reporter writes for a session. */
export type SessionRecord = {
  sessionId: string
  status: 'busy' | 'waiting' | 'idle'
  waitingFor?: string
  waitingDetail?: string
  lastTurnCompletedAt?: number
  firstPrompt?: string
  surface: 'terminal' | 'desktop' | 'vscode' | 'mobile' | null
  stateSince: number
  updatedAt: number
}

export type Column = 'needs' | 'working' | 'done'

export type BoardSession = {
  id: string
  /** The desktop app's own id (`local_…`), when a desktop record matches. */
  localId?: string
  name: string
  cwd: string
  kind: AgentEntry['kind']
  surface: SessionRecord['surface']
  column: Column
  isUnknown: boolean
  waitingFor?: string
  waitingDetail?: string
  since: number
  firstPrompt?: string
  /** The desktop app's one-line wrap-up of what finished, when a desktop record has one. */
  summary?: string
}

/** What the leader publishes in `$.store` for every board pane and badge. */
export type Snapshot = {
  at: number
  sessions: BoardSession[]
  /** Project identity per session id. */
  projects: Record<string, { key: string; label: string }>
  error?: string
  /** Whether the desktop app's session records could be read. */
  appSource?: 'ok' | 'unavailable'
}
