import type { AgentEntry } from '../../hooks/core/types'

export const agents: AgentEntry[] =
[
  { "pid": 41001, "cwd": "/Users/me/code/alpha", "kind": "interactive", "startedAt": 1000, "sessionId": "3f6c1a52-7d0e-4b8a-9c21-5e4a8f10b6d3", "name": "alpha main", "status": "idle" },
  { "pid": 41002, "cwd": "/Users/me/code/alpha", "kind": "interactive", "startedAt": 2000, "sessionId": "a91d47e8-02bc-4f35-8e6a-1c7b3d95f204", "name": "alpha tests", "status": "idle" },
  { "pid": 41003, "cwd": "/Users/me/code/beta", "kind": "interactive", "startedAt": 3000, "sessionId": "c5e20b94-6a13-4d7f-b8e0-93a2f1d46c57", "name": "beta refactor", "status": "busy" },
  { "pid": 41004, "cwd": "/Users/me/code/gamma", "kind": "background", "startedAt": 4000, "sessionId": "0b8f3d6a-e4c7-41a9-a5d2-7f61c90e8b34", "name": "gamma nightly", "state": "blocked" },
  { "pid": 41005, "cwd": "/Users/me/code/gamma", "kind": "background", "startedAt": 5000, "sessionId": "7e2a95c1-b3d8-4f60-9a47-2d1e8c53f9b0", "name": "gamma lint", "status": "idle", "state": "completed" }
]
