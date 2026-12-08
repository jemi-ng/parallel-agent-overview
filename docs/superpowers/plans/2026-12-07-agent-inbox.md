# Agent Inbox Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A Claude Code mod that shows every local Claude Code session on a Jira-like board (Needs you / Working / Done) inside the Claude desktop app, with exact status, jump-to-session, folder and AI-theme grouping, and theme deadlines.

**Architecture:** One plugin, one hooks module, three roles. A *reporter* in every session writes that session's state (from `session.state`, `tool.call`, `turn.complete`) to the plugin's shared `$.store`. One elected *poller* per machine merges `claude agents --json --all` with those records into a snapshot, fires notifications and runs the theme classifier. The *board* pane and status-line badge in every session draw that snapshot. All decisions (status, grouping, sorting, wording, theme prompt/parse) live in pure functions under `hooks/core/` with their own tests.

**Tech Stack:** TypeScript + JSX against the Claude Code mod API (`claude-code`, build 2.1.332+); tests with `claude-code/testing` via `claude plugin test`; `claude plugin validate`; `tsc`; GitHub Actions.

**Spec:** `docs/superpowers/specs/2026-12-07-agent-inbox-design.md`

## Global Constraints

- Repo: `~/Developer/agent-inbox`; plugin name `agent-inbox`; MIT license.
- No DOM, no Node APIs in the module: everything outside goes through `$` (`$.process`, `$.store`, `$.fs`, `$.model`, `$.clock`, `$.ui`).
- Never edit `~/.claude/settings.json` or any global config.
- No real user session data committed: fixtures are hand-written or scrubbed (paths → `/Users/me/…`, names invented).
- Look and feel per spec "Look and feel": app elements and theme colours only; rows with hairlines, not cards; amber only for Needs you, red only for due-soon; Working/Done neutral; quoted pending question is the one bold element; board column weights Needs you > Working > Done.
- Copy, exact (tabs redesign, 2026-12-09; see spec): tabs `N Needs you`, `N Working`, `N Done` (just the name, no count, when 0); short ages `12m`, `2h`, `2d` (the long state labels `waiting N min` etc. stay in `format.ts` for toasts and the widget); buttons `Open board`, `Clear done`; deadline tags `due in N days` (≤ 3 days), `due today`, `overdue`; unknown status tooltip `Status unknown: this session started before Agent Inbox was running.`; scratch-workspace group `No folder`. Sentence case, no middle-dot meta strings.
- Session sources (spec "Data sources"): `claude agents --json --all` (running), reporter records, and the desktop app's `local_*.json` records (optional, read-only, parsed defensively).
- Polling: leader polls every 3 s while any pane is open, else 15 s; lease renewed every 10 s, lapses after 25 s.
- Records of sessions gone from the list are pruned after 24 h. `waitingDetail` ≤ 200 chars.
- Commits: Angular style `type(scope): subject`, lowercase imperative; **no** Claude co-author trailer (user's rule). One logical change per commit.
- Before any UI task: a **mockup review** with the user (user's standing rule). Milestone 1's views were approved on 2026-12-07; new UI (theme menu, deadline editor) needs a new mockup first.

## Review Focus

1. **A resumed session reuses its `sessionId` with a new pid**, and its old record says `waiting`. Expected: the stale record is ignored (record `updatedAt` older than the list entry's `startedAt`), so the card isn't stuck in Needs you. → Task 2 test.
2. **The leader session closes or hangs.** Expected: another session takes the lease within 25 s, the board keeps updating, and nobody gets the same toast twice. → Task 6 test.
3. **`claude agents --json` fails, times out or prints non-JSON.** Expected: the board keeps the last snapshot and shows `Couldn't refresh sessions. Retrying.`; it does not empty the board. → Task 6 test.
4. **Long session names and long pending questions in the narrow dock** (~30 columns). Expected: one line each, cut with `…`, never wrapping into the next row. → Task 4 test.
5. **Haiku replies with junk, or coins a new theme for every session.** Expected: unparseable replies fall back to the project name; the prompt lists existing themes and the parser maps case/spacing variants onto an existing theme (`job hunt` → `Job hunt`). → Task 12 test.

---

## File Structure

```
agent-inbox/
  .claude-plugin/plugin.json          manifest (name, version, description, types)
  .claude-plugin/marketplace.json     one-line install (Task 15)
  hooks/hooks.json                    { "modules": ["./register.tsx"] }
  hooks/register.tsx                  wires roles: reporter, poller, board, commands
  hooks/core/types.ts                 shared data types (no `$`)
  hooks/core/status.ts                columnFor, mergeSessions
  hooks/core/group.ts                 projectFor, groupSessions, sortRows
  hooks/core/format.ts                stateLabel, dueLabel, truncate
  hooks/core/prefs.ts                 applyPrefs (snooze, clear done)
  hooks/core/themes.ts                buildThemePrompt, parseThemeReply, scoreEval
  hooks/reporter.ts                   per-session record writer
  hooks/poller.ts                     lease, poll, merge, notify, prune, classify
  hooks/store.ts                      typed $.store keys and helpers
  hooks/views/inbox.tsx               dock view
  hooks/views/board.tsx               full view
  hooks/views/widget.tsx              widget view
  hooks/views/row.tsx                 shared row element
  types/index.d.ts                    PluginState contract (if atoms are used)
  tests/*.test.ts(x)                  one per module
  tests/fixtures/agents.json          scrubbed `claude agents --json --all` sample
  evals/themes.json                   20 made-up sessions with expected theme/due
  examples/agent-inbox-themes/SKILL.md example preferences skill
  docs/superpowers/{specs,plans}/     spec and this plan
  docs/spikes.md                      spike findings (Task 1)
  .github/workflows/ci.yml            validate + tsc + test (Task 15)
  README.md, LICENSE, tsconfig.json, .gitignore
```

### Store keys (`hooks/store.ts`)

| Key | Value | Writer |
|---|---|---|
| `rec:<sessionId>` | `SessionRecord` | reporter |
| `lease` | `{ owner: string; until: number }` (versioned writes) | poller |
| `snapshot` | `Snapshot` | leader |
| `panesOpen:<sessionId>` | `number` (epoch ms, heartbeat) | board |
| `prefs` | `Prefs` | board |
| `theme:<sessionId>` | `{ theme: string; due?: string; source: 'auto' \| 'manual' }` | leader / board |
| `themeDue:<theme>` | `{ due: string; source: 'auto' \| 'manual' }` | leader / board |

---

## Milestone 1: board with exact status

### Task 1: Scaffold the repo and run the three spikes

**Files:**
- Create: `.claude-plugin/plugin.json`, `hooks/hooks.json`, `hooks/register.tsx`, `tsconfig.json`, `.gitignore`, `LICENSE`, `README.md` (one-paragraph stub), `docs/spikes.md`
- Move: the spec and this plan into `docs/superpowers/`

**Interfaces:**
- Produces: a loadable plugin named `agent-inbox`; `docs/spikes.md` answering the three questions below, which Tasks 5, 6 and 9 read.

- [ ] **Step 1:** `mkdir -p ~/Developer/agent-inbox && cd ~/Developer/agent-inbox && git init && git branch -m main`; copy spec and plan into `docs/superpowers/`.
- [ ] **Step 2:** Write the manifest (`{ "name": "agent-inbox", "version": "0.1.0", "description": "See every Claude Code session on one board: needs you, working, done." }`), `hooks.json`, and a throwaway `register.tsx` that on `session.start` writes `{ at: Date.now(), surface: e.surface, isInteractive: e.isInteractive }` to `$.store` key `spike:<sessionId>`, sets `$.ui.status` to the count of `spike:` keys it can read, and on `session.state` sets `$.ui.status(e.status + (e.waitingFor ? ' ' + e.waitingFor : ''))`. Registers `/inbox-spike` which opens a pane containing three `Link`s: `claude://resume?session=<id>`, `claude://session/<id>`, `claude://code/session/<id>` for another live session id taken from `claude agents --json`.
- [ ] **Step 3:** Run `claude plugin validate .` and `tsc -p .`. Expected: no errors.
- [ ] **Step 4: Spike A — loads everywhere.** Start the mod in a terminal session (`claude --plugin-dir ~/Developer/agent-inbox`) and in a desktop Code-tab session (install from the local folder). Expected: the status line shows the state changing in both. Record whether `e.surface`, `e.isInteractive` differ, and whether background sessions (`claude agents` dispatch) load it.
- [ ] **Step 5: Spike B — shared store.** With two sessions open, each status line shows `2`. Record yes/no.
- [ ] **Step 6: Spike C — jump.** In the desktop app, click each link. Record which (if any) switches to that session. If none: check how agent-center builds its links (`ayanguas/agent-center`, search `claude://`) and try that form. Record the working URL template, or "none".
- [ ] **Step 7:** Write the three results in `docs/spikes.md`, then replace `register.tsx` with an empty `register` (keep manifest). Commit: `chore: scaffold agent-inbox plugin and record spike findings`.

**Stop rule:** if Spike A shows desktop sessions don't load the mod, or Spike B shows no shared store, stop and bring it to the user: the spec's fallback ("status unknown" for those sessions) may then cover too much to be worth building.

### Task 2: Status merge

**Files:**
- Create: `hooks/core/types.ts`, `hooks/core/status.ts`, `tests/status.test.ts`, `tests/fixtures/agents.json`

**Interfaces:**
- Produces:
  - `type AgentEntry = { pid: number; cwd: string; kind: 'interactive' | 'background'; startedAt: number; sessionId: string; name: string; status: 'busy' | 'idle'; state?: string }` (the `claude agents --json` shape)
  - `type SessionRecord = { sessionId: string; status: 'busy' | 'waiting' | 'idle'; waitingFor?: string; waitingDetail?: string; lastTurnCompletedAt?: number; firstPrompt?: string; surface: 'terminal' | 'desktop' | 'vscode' | 'mobile' | null; stateSince: number; updatedAt: number }`
  - `type Column = 'needs' | 'working' | 'done'`
  - `type BoardSession = { id: string; name: string; cwd: string; kind: AgentEntry['kind']; surface: SessionRecord['surface']; column: Column; isUnknown: boolean; waitingFor?: string; waitingDetail?: string; since: number; firstPrompt?: string }`
  - `columnFor(entry: AgentEntry | undefined, record: SessionRecord | undefined): { column: Column; isUnknown: boolean } | null` (null = gone)
  - `mergeSessions(list: AgentEntry[], records: Record<string, SessionRecord>, now: number): BoardSession[]`

- [ ] **Step 1: Write failing tests** in `tests/status.test.ts` (import `{ test, expect } from 'claude-code/testing'`):
  - `record waiting → needs`: entry idle + record `{status:'waiting', waitingFor:'permission prompt'}` → `{column:'needs', isUnknown:false}`
  - `background blocked → needs`: entry `{kind:'background', status:'idle', state:'blocked'}`, no record → `needs`
  - `busy → working`: entry busy, no record → `working`; record busy, entry idle → `working`
  - `idle after a turn → done`: record `{status:'idle', lastTurnCompletedAt: 1}` → `{done, isUnknown:false}`
  - `idle with no record → done, unknown`: → `{done, isUnknown:true}`
  - `not in list → null` (gone), whatever the record says
  - **Review Focus 1:** record `{status:'waiting', updatedAt: 100}`, entry `{startedAt: 200, status:'idle'}` → `{done, isUnknown:true}`
  - `mergeSessions` on `tests/fixtures/agents.json` (5 entries: 2 interactive idle, 1 busy, 1 background blocked, 1 completed background) + 2 records → expected columns per entry; `since` = record `stateSince`, else entry `startedAt`.
- [ ] **Step 2:** `claude plugin test .` → FAIL (`columnFor` not defined).
- [ ] **Step 3:** Implement in `hooks/core/status.ts`. A record counts only if `record.updatedAt >= entry.startedAt`.
- [ ] **Step 4:** `claude plugin test .` → PASS.
- [ ] **Step 5:** Commit `feat(core): merge session list and reporter records into board columns`.

### Task 3: Grouping and sort order

**Files:**
- Create: `hooks/core/group.ts`, `tests/group.test.ts`

**Interfaces:**
- Consumes: `BoardSession` (Task 2)
- Produces:
  - `projectFor(cwd: string, repoRoot: string | null): { key: string; label: string }`. Scratch workspaces (path contains `/Claude/scratch-workspaces/`) → `{ key: 'none', label: 'No folder' }`; else repo root if given, else `cwd`; label = basename.
  - `type Grouping = 'status' | 'theme' | 'project'`
  - `type Group = { key: string; label: string; due?: string; rows: Record<Column, BoardSession[]> }`
  - `groupSessions(sessions: BoardSession[], by: Grouping, lookup: { project: (s) => {key,label}; theme: (s) => {key,label,due?} }, now: number): Group[]`
  - `sortRows(rows: BoardSession[], dueOf: (s) => string | undefined, now: number): BoardSession[]`: deadline soonest first, no deadline last, then oldest `since` first.

- [ ] **Step 1: Failing tests:** scratch path → `No folder`; two cwds in one repo → same key; groups ordered by soonest deadline among their rows, then by count in `needs` descending, then label; `sortRows` order as specified; `by:'status'` returns one group `key:'all'`.
- [ ] **Step 2:** run → FAIL. **Step 3:** implement. **Step 4:** run → PASS.
- [ ] **Step 5:** Commit `feat(core): group sessions by project or theme and sort by deadline`.

### Task 4: Wording

**Files:**
- Create: `hooks/core/format.ts`, `tests/format.test.ts`

**Interfaces:**
- Produces:
  - `stateLabel(s: BoardSession, now: number): string` → `waiting 12 min` / `running 4 min` / `finished 3 min ago` / `finished 2 h ago` (≥ 60 min → hours, rounded down; < 1 min → `1 min`)
  - `dueLabel(due: string | undefined, now: number): { text: string; isSoon: boolean } | null`; ISO date; `due today`, `due in N days` (isSoon when ≤ 3), `overdue` (isSoon), > 3 days → `due Mon D` not soon
  - `truncate(text: string, columns: number): string`: single line (newlines → space), cut with `…` to fit `columns`
  - `waitingText(s: BoardSession): string | null`: `Allow <detail>?` for `permission prompt`, the quoted question for `input needed`, else `waitingFor`

- [ ] **Step 1: Failing tests** with the exact strings above, including **Review Focus 4:** `truncate('Allow git push --force-with-lease origin feat/claude-usage-bar?', 30)` → 30 chars ending in `…`; multi-line question → one line.
- [ ] **Steps 2–4:** FAIL → implement → PASS.
- [ ] **Step 5:** Commit `feat(core): add state, deadline and truncation labels`.

### Task 5: Reporter

**Files:**
- Create: `hooks/store.ts`, `hooks/reporter.ts`, `tests/reporter.test.ts`
- Modify: `hooks/register.tsx` (call `registerReporter(on)`)

**Interfaces:**
- Consumes: `SessionRecord` (Task 2)
- Produces:
  - `store.ts`: `recKey(id)`, `readRecords($): Promise<Record<string, SessionRecord>>` (lists keys with prefix `rec:`; if `$.store` has no key listing, keep an index key `recIds: string[]` updated with a versioned write), `writeRecord($, rec)`
  - `registerReporter(on: On): void`

- [ ] **Step 1: Failing tests** (`claude-code/testing`, engine stubbed as in the example `pane.test.tsx`):
  - after `session.start` → `rec:<id>` exists with `status:'idle'`, `surface` from the event
  - `session.state {status:'waiting', waitingFor:'permission prompt'}` after a `tool.call {tool:'Bash', command:'git push'}` → record `waitingDetail: 'Bash: git push'`
  - `tool.call {tool:'AskUserQuestion', questions:[{question:'Which grouping?'}]}` then waiting `input needed` → `waitingDetail: 'Which grouping?'`
  - leaving `waiting` clears `waitingDetail`; `stateSince` updates only when `status` changes
  - `turn.complete` sets `lastTurnCompletedAt`
  - first `prompt.submit` sets `firstPrompt` (first 500 chars); later ones don't
  - `waitingDetail` capped at 200 chars
- [ ] **Steps 2–4:** FAIL → implement → PASS. Track in-flight tool calls in module memory keyed by `tool_use_id`; the detail is the most recent unfinished call.
- [ ] **Step 5:** Commit `feat(reporter): record each session's state and pending question`.

### Task 6: Poller, lease and snapshot

**Files:**
- Create: `hooks/poller.ts`, `tests/poller.test.ts`
- Modify: `hooks/register.tsx`, `hooks/store.ts`

**Interfaces:**
- Consumes: `mergeSessions` (Task 2), `projectFor` (Task 3), `readRecords` (Task 5). `AgentEntry.status` is optional: background entries may carry only `state` (spike finding).
- Produces:
  - `type Snapshot = { at: number; sessions: BoardSession[]; projects: Record<string, {key: string; label: string}>; error?: string }`
  - `tryLead($, me: string, now: number): Promise<boolean>`: versioned write of `lease`; takes it if absent, owned by `me`, or `until < now`; sets `until = now + 25_000`
  - `pollOnce($, now: number): Promise<Snapshot>`: `$.process.run(['claude','agents','--json','--all'])`, parse, merge, resolve repo roots with `git -C <cwd> rev-parse --show-toplevel` (cached per cwd in module memory), write `snapshot`
  - `needsTransitions(prev: Snapshot | null, next: Snapshot): BoardSession[]`: sessions newly in `needs`
  - `registerPoller(on: On): void`: `$.clock.every(10_000, renew lease)`; leader polls every 3 s if any `panesOpen:*` heartbeat < 10 s old, else 15 s; toasts `<name> needs you: <waitingText>` for each transition when `prefs.notify` is on; prunes `rec:` of sessions absent from the list for > 24 h.

- [ ] **Step 1: Failing tests:**
  - two sessions call `tryLead` → exactly one true; after `until` passes, the other gets it (**Review Focus 2**)
  - `pollOnce` with `process.run` stubbed to the fixture → snapshot sessions/columns as Task 2 expects
  - **Review Focus 3:** `process.run` exit 1 / stdout `not json` → returned snapshot keeps previous `sessions`, `error: "Couldn't refresh sessions. Retrying."`
  - `needsTransitions`: idle→needs reported once; needs→needs not reported
  - only the leader toasts (non-leader session sees no `ui.toast` call)
- [ ] **Steps 2–4:** FAIL → implement → PASS.
- [ ] **Step 5:** Commit `feat(poller): elect one poller per machine and publish a session snapshot`.

### Task 6b: Desktop app session records (added 2026-12-08 after the spikes)

**Files:**
- Create: `hooks/core/app-sessions.ts`, `hooks/app-sessions-io.ts`, `tests/app-sessions.test.ts`, `tests/fixtures/app-session.json` (scrubbed: invented title, `/Users/me/...` paths, random uuids)
- Modify: `hooks/poller.ts` (`pollOnce` merges it), `tests/poller.test.ts`

**Interfaces:**
- Consumes: `BoardSession`, `mergeSessions` (Task 2), `Snapshot` (Task 6)
- Produces:
  - `type AppSession = { localId: string; cliSessionId: string; title: string; cwd: string; lastActivityAt: number; lastTurnEdgeAt?: number; isArchived: boolean; needsAction: boolean }`
  - `parseAppSession(json: unknown): AppSession | null`: null unless `sessionId` starts with `local_` and `cliSessionId`, `title`, `cwd` are strings; `needsAction` = non-empty `postTurnSummary.needs_action` or non-null `interruptedAwaitingPerson`
  - `mergeAppSessions(board: BoardSession[], app: AppSession[], now: number): BoardSession[]`: for a board session whose id matches an `AppSession.cliSessionId`, set `localId`, use `title` as `name`, and set `surface: 'desktop'` when null; for an `AppSession` not on the board, not archived, with `lastActivityAt` within 7 days, add a row: column `needs` if `needsAction` else `done`, `since` = `lastTurnEdgeAt ?? lastActivityAt`, `kind: 'interactive'`, `surface: 'desktop'`, `isUnknown: false`
  - `readAppSessions($): Promise<{ sessions: AppSession[]; isAvailable: boolean }>` in `app-sessions-io.ts`: lists `<HOME>/Library/Application Support/Claude/claude-code-sessions/*/*/local_*.json` with `$.fs.list`, reads each with `$.fs.read`, keeps what parses; any thrown error → `{ sessions: [], isAvailable: false }`
  - `Snapshot` gains `appSource: 'ok' | 'unavailable'`; the pane footer (Task 8) shows `Desktop history unavailable: showing running sessions only.` when unavailable
- Also amend Task 2's `BoardSession` with `localId?: string` (add it in this task).

- [ ] **Step 1: Failing tests:** parse the fixture → expected `AppSession`; wrong shape (array, missing `cliSessionId`, `sessionId` without `local_`) → null; `mergeAppSessions` cases: running match gets `localId` and title; not-running recent → `done`; `needsAction` → `needs`; archived or > 7 days old → omitted; `pollOnce` with `$.fs.list` throwing → snapshot `appSource: 'unavailable'` and the running sessions intact.
- [ ] **Steps 2–4:** FAIL → implement → PASS.
- [ ] **Step 5:** Commit `feat(core): add desktop app session records as a fallback source`.

### Task 7: Mockup check before building views

- [ ] **Step 1:** Re-open the approved revised mockup (conversation of 2026-12-07; spec "Look and feel") and list for the user any place the mod's elements (`Box`, `Text`, `Button`, `Link`; check `$.ui.resolve(e)` element props in the types) can't match it: e.g. tinted background behind the quoted question, hairline borders, column widths. Propose the nearest native rendering for each.
- [ ] **Step 2:** Get the user's OK on those substitutions before Task 8. Record them in the spec's "Look and feel" section. Commit `docs: note native rendering choices for the board views`.

### Task 8: Board views and status badge

**Files:**
- Create: `hooks/views/row.tsx`, `hooks/views/inbox.tsx`, `hooks/views/board.tsx`, `hooks/views/widget.tsx`, `tests/views.test.tsx`
- Modify: `hooks/register.tsx`

**Interfaces:**
- Consumes: `Snapshot` (Task 6), `groupSessions`/`sortRows` (Task 3), format functions (Task 4)
- Produces: `/inbox` command (opens pane id `agent-inbox`, title `Agent inbox`); `/inbox board` (opens with `placement: 'full'`); `ui.render` hook on `{ component: 'Pane', requestId: 'agent-inbox' }` switching on `e.props.placement` (`widget` → widget, `full` → board, else inbox); status badge `N need you` via `$.ui.status` in every session, refreshed when `snapshot` changes (poll the store every 3 s with `$.clock.every`), cleared at 0; pane heartbeat `panesOpen:<sessionId>` every 5 s while drawn.

- [ ] **Step 1: Failing tests** (mount with a stubbed `snapshot` read, like `pane.test.tsx`), on `desktop` and `terminal`:
  - dock: headers `Needs you (2)`, `Working (2)`, `Done (5)`; Done rows hidden until expanded; needs rows show the quoted `waitingText`; `Open board` button present
  - full: column header order and counts; group labels in deadline order
  - widget: text `2 need you, 2 working`
  - unknown-status row shows `?` and the exact tooltip copy
  - empty snapshot: `No sessions running. Start one and it shows up here.`
  - snapshot with `error`: the error line shows above the rows
- [ ] **Steps 2–4:** FAIL → implement → PASS.
- [ ] **Step 5:** Manual check: open `/inbox` in the desktop app with 3+ real sessions; take a screenshot of dock and board; compare with the mockup; fix differences. Save screenshots to `docs/screenshots/` (names scrubbed of anything personal).
- [ ] **Step 6:** Commit `feat(board): add inbox, board and widget views with status badge`.

### Task 9: Open a session

**Files:**
- Modify: `hooks/views/row.tsx`, `tests/views.test.tsx`

**Interfaces:**
- Consumes: `BoardSession.localId` (Task 6b); spike result in `docs/spikes.md`: the desktop pane refuses non-`https:` `Link`s, and `open claude://claude.ai/epitaxy/<localId>` switches the app's main window.
- Produces: `openTarget(s: BoardSession): { kind: 'open'; url: string } | { kind: 'copy'; text: string }`: `open` with `claude://claude.ai/epitaxy/${localId}` when `localId` is set, else `copy` with `claude --resume ${id}`

- [ ] **Step 1: Failing tests:** session with `localId` → `{kind:'open', url:'claude://claude.ai/epitaxy/local_…'}`; without → `{kind:'copy', text:'claude --resume <id>'}`; pressing the row's Open button runs `$.process.run(['open', url])` (stub `process.run` and assert the argv); copy path calls `$.ui.copy` and toasts `Copied resume command`; `open` exiting non-zero falls back to copy.
- [ ] **Steps 2–4:** FAIL → implement (each row gets an `Open` `Button`; no `Link`s) → PASS.
- [ ] **Step 5:** Manual: click a desktop row → app switches to it. Commit `feat(board): open a session from its row`.

**Milestone 1 done:** `claude plugin validate .`, `tsc -p .`, `claude plugin test .` all pass; board works on real sessions.

---

## Milestone 2: inbox niceties

### Task 10: Snooze, clear done, notification toggle, where-it-runs label

**Files:**
- Create: `hooks/core/prefs.ts`, `tests/prefs.test.ts`
- Modify: `hooks/views/*.tsx`, `hooks/poller.ts`, `tests/views.test.tsx`

**Interfaces:**
- Produces:
  - `type Prefs = { notify: boolean; grouping: Grouping; snoozed: Record<string, { until: number | 'change'; column: Column }>; clearedDone: Record<string, number> }`; default `{ notify: true, grouping: 'status', snoozed: {}, clearedDone: {} }`
  - `applyPrefs(sessions: BoardSession[], prefs: Prefs, now: number): { visible: BoardSession[]; snoozed: BoardSession[] }`: a snooze ends at `until` or, for `'change'`, when the session's column differs from the stored one; `clearedDone` hides a Done row until its `since` is newer than the stored time
  - `surfaceLabel(s: BoardSession): 'desktop' | 'terminal' | 'VS Code' | 'background'`

- [ ] **Step 1: Failing tests** for each rule above; badge count and toasts skip snoozed sessions; grouping toggle persists across a remount.
- [ ] **Steps 2–4:** FAIL → implement (row menu: `Snooze 30 min`, `Snooze 2 h`, `Snooze until it changes`; `Clear done`; `Notifications on/off` in the pane header) → PASS.
- [ ] **Step 5:** Commit `feat(board): add snooze, clear done and notification toggle`.

---

## Milestone 3: auto-themes and deadlines

### Task 11: Mockup for theme controls

- [ ] **Step 1:** Mock up (inline visual) the row menu with `Move to theme…`, the theme picker, the theme deadline editor on a group header (`Set deadline`, `Clear deadline`), and the `Theme` grouping in dock and board. Use the approved look-and-feel rules.
- [ ] **Step 2:** Critique with the frontend-design skill, revise, get the user's approval. Record decisions in the spec. Commit `docs: add theme controls design`.

### Task 12: Theme prompt and parser

**Files:**
- Create: `hooks/core/themes.ts`, `tests/themes.test.ts`

**Interfaces:**
- Produces:
  - `type ThemeInput = { name: string; project: string; firstPrompt?: string; today: string }`
  - `buildThemePrompt(input: ThemeInput, themes: string[], rules: string | null): string`: asks for one line of JSON `{"theme": "...", "due": "YYYY-MM-DD" | null}`; says to reuse an existing theme when it fits, else coin one of ≤ 3 words in sentence case; includes `rules` verbatim under a `User's rules` heading when present; resolves relative dates against `today`
  - `parseThemeReply(text: string, themes: string[], fallback: string): { theme: string; due?: string }`: first JSON object in the text; theme matched to an existing one case- and whitespace-insensitively; invalid/missing → `{ theme: fallback }`; `due` kept only if a valid ISO date
  - `scoreEval(cases: EvalCase[], answers: { theme: string; due?: string }[]): { themeAccuracy: number; dueAccuracy: number; failures: string[] }` with `type EvalCase = { input: ThemeInput; expectTheme: string; expectDue?: string }`

- [ ] **Step 1: Failing tests:** prompt contains existing themes and rules text only when rules given; **Review Focus 5:** `parseThemeReply('Sure! {"theme":"job hunt","due":null}', ['Job hunt'], 'api')` → `{theme:'Job hunt'}`; `'no idea'` → `{theme:'api'}`; bad date dropped; `scoreEval` arithmetic.
- [ ] **Steps 2–4:** FAIL → implement → PASS.
- [ ] **Step 5:** Commit `feat(themes): build classifier prompt and parse replies strictly`.

### Task 13: Classifier, preferences skill, overrides and deadlines

**Files:**
- Create: `examples/agent-inbox-themes/SKILL.md`, `tests/classify.test.ts`
- Modify: `hooks/poller.ts`, `hooks/views/*.tsx`, `hooks/core/group.ts` (theme lookup)

**Interfaces:**
- Consumes: Task 12 functions; `theme:*`, `themeDue:*` store keys
- Produces: `classifyPending($, snapshot: Snapshot, today: string): Promise<void>` (leader only, at most 5 sessions per poll, `$.model.complete({ model: 'haiku', prompt })`); rules read with `$.fs.read('~/.claude/skills/agent-inbox-themes/SKILL.md')` (expand `~` via `$.session` home or `HOME` from `$.process.hookEnv()`), missing file → `null`; `/inbox rules` copies the example skill there if absent and tells the user the path.

- [ ] **Step 1: Failing tests:** unthemed session → one model call, `theme:<id>` written with `source:'auto'`; themed session → no call; `source:'manual'` never overwritten; extracted `due` writes `themeDue:<theme>` only if no manual deadline exists; rules text reaches the prompt when the file exists; model failure → project name, retried next poll at most 3 times.
- [ ] **Steps 2–4:** FAIL → implement, including the Task 11 UI (move to theme, set/clear theme deadline, `Theme` grouping, red `due…` tag only when `isSoon`) → PASS.
- [ ] **Step 5:** Commit `feat(themes): classify sessions into themes with optional user rules and deadlines`.

### Task 14: Theme eval

**Files:**
- Create: `evals/themes.json`, `evals/README.md`
- Modify: `hooks/register.tsx` (`/inbox eval`), `tests/themes.test.ts`

**Interfaces:**
- Consumes: `buildThemePrompt`, `parseThemeReply`, `scoreEval` (Task 12)
- Produces: `/inbox eval` runs all cases twice (without rules, with the example skill's rules) through `$.model.complete({ model: 'haiku' })` and returns text: theme accuracy, deadline accuracy, total tokens, failures, and `PASS` if theme accuracy ≥ 0.85 with rules, else `FAIL`.

- [ ] **Step 1:** Write `evals/themes.json`: 20 made-up cases across 5 themes (e.g. Job hunt, Agent inbox, YouTube, Home admin, Learning), 6 of them with a stated deadline ("due Friday", "by Jan 15"), 3 deliberately ambiguous ones decided by the example rules.
- [ ] **Step 2: Failing test:** with `$.model.complete` stubbed to return the expected answers, `/inbox eval` returns `PASS` and `theme accuracy 100%`; with all-wrong answers, `FAIL`.
- [ ] **Steps 3–4:** implement → PASS.
- [ ] **Step 5:** Run `/inbox eval` for real; paste the result into `evals/README.md`. If < 0.85, adjust the prompt (Task 12), re-run, and record both runs.
- [ ] **Step 6:** Commit `feat(themes): add theme eval command and made-up eval set`.

---

## Milestone 4: ship

### Task 15: CI, install, README

**Files:**
- Create: `.github/workflows/ci.yml`, `.claude-plugin/marketplace.json`
- Modify: `README.md`

- [ ] **Step 1:** `ci.yml`: on push/PR, `ubuntu-latest`, Node 22, `npm i -g @anthropic-ai/claude-code`, then `claude plugin validate .`, `tsc -p .`, `claude plugin test .`. Push to a branch and confirm the run is green (repo creation and visibility per the user's `github-push` skill; ask before making it public).
- [ ] **Step 2:** `marketplace.json` so `/plugin install agent-inbox --marketplace <owner>/agent-inbox` works; test it on a clean config dir (`CLAUDE_CONFIG_DIR=$(mktemp -d)`).
- [ ] **Step 3:** README via the `good-readme` skill: what it is and the problem, a GIF/screenshots from `docs/screenshots/`, one-line install, how status is detected (architecture diagram: reporter → store → poller → board), the preferences skill, the eval results, limitations (spike findings, "status unknown"), prior art credits.
- [ ] **Step 4:** Commit `docs: add readme, ci and marketplace install`.

---

## Self-review notes

- Spec coverage: views (T8), status rules (T2), reporter incl. `waitingDetail` (T5), poller/lease/notify/prune (T6), open (T9), snooze/clear/notify/surface label (T10), project grouping incl. No folder (T3), themes, rules skill, overrides, deadlines, eval (T11–14), CI/README/install (T15), spikes/risks (T1), mockup rule (T7, T11).
- Left to the implementer: polling the store vs. an atom for redraws, exact element props for colour, test fixture contents beyond the cases named.
