# Agent Inbox: design

Date: 2026-12-07 · Status: draft for approval

## Intent and why

The user runs many Claude Code sessions at once (terminal, Claude desktop app Code tab, background agents) and loses track of which are working, waiting on them, or finished. Claude Code's Agent View (`claude agents`) groups sessions this way but is terminal-only and awkward; the desktop app's sidebar has no "needs you" inbox. The user does not want a separate app.

Agent Inbox is a **mod for the Claude desktop app** (it also works in the terminal) that shows every local Claude Code session on one board, Jira-style: columns **Needs you → Working → Done**, rows grouped by project or theme. Clicking a card jumps to the session.

It is also a **portfolio project** for an MLE role on Grab's model-training platform: it ships as a clean public GitHub repo with a clear README, screenshots and tests. The auto-theme classifier (milestone 3) is the ML showcase: a model in the loop, with a labelled eval set and a measured accuracy.

## Goals

1. See at a glance which sessions need the user, across all session kinds (desktop Code tab, terminal, background agents).
2. A Jira-like board inside the Claude app, plus a narrow inbox that sits beside the chat.
3. Accurate status: "Needs you" and "Done" are told apart from real signals, not guessed from timestamps.
4. Group sessions by project folder automatically; then by AI-assigned themes that the user can steer.
5. One-click jump to a session.
6. Installable with one line from a public GitHub repo; tested; documented with screenshots.

## Non-goals (v1)

- Answering permission prompts or questions from the board (the mod API cannot answer another session's prompt; we jump to the session instead).
- Web chats (claude.ai, ChatGPT) and AI "where was I?" summaries: later.
- Starting, stopping or deleting sessions from the board.
- Subagents (Agent tool calls inside a session, including `run_in_background`). They are part of their parent session, not sessions of their own; their parent's card shows `busy` while they run. "Background agents" in this doc means `claude agents` background sessions only.
- Windows/Linux polish: macOS first; nothing should be macOS-only without reason.

## Anti-goals (failure even if it "works")

- A separate app or browser tab to open.
- Showing a guessed status as fact. When we don't know why a session is idle, the card says so.
- Editing the user's `~/.claude/settings.json` or other global config.
- Spending noticeable money/time on model calls: each session is classified once, with a small model, and cached.

## Prior art (researched 2026-12-07)

| Tool | Taken from it |
|---|---|
| agent-center (ayanguas) | The board UI the user likes: clear columns, Jira feel; `claude://` open links |
| agents-panel mod (nimrodfisher/claude-data-mods) | Status-line badge, "Clear finished", in-app mod panel |
| agent-panel (EmirC356) | Label for where a session runs (terminal / desktop / VS Code) |
| claude-session-monitor | Snooze; notify when a session starts needing you |
| nudged | (Answering prompts from the board: not possible in a mod; non-goal) |

None combines: inside the app, every session kind, exact status, jump-to-session, auto-themes.

## Approaches considered (status detection)

1. **`claude agents --json` only.** No setup, official. But for interactive (terminal and desktop) sessions `status` is only `busy` or `idle`, so "waiting on you" and "finished" look the same. Rejected: it can't do the inbox's main job.
2. **Session list + the mod's own hooks (chosen by the user).** The list says which sessions exist, their name, folder, kind and busy/idle. The mod, loaded in every session, listens to `session.state` (`busy` / `waiting` + `waitingFor` / `idle`) and `turn.complete`, and records each change. Exact, and needs no settings edit because a mod's hooks run in every session where the plugin is enabled.
3. **Transcript parsing** (claude-session-monitor style). No setup, but a heuristic based on file timing; mislabels long tasks. Rejected for accuracy.

## Design

### Shape

One Claude Code plugin (a mod) with two roles, both in the same hooks module:

- **Reporter.** Runs in every session. On `session.start`, `session.state`, `turn.complete` and `session.end` it writes this session's record (below) to a shared store.
- **Board.** A pane the user opens with `/inbox` (and a status-line badge that opens it). It reads the merged snapshot (below) and draws.
- **Poller (one per machine).** Badge and notifications must work with no pane open, without every session polling and toasting. Sessions elect one leader through a versioned write (`ifVersion`) of a lease in `$.store`, renewed every 10 s and taken over when it lapses. The leader polls `claude agents --json --all` (every 3 s while any pane is open, else every 15 s), merges it with the reporter records, writes the merged snapshot to `$.store`, and alone fires "needs you" notifications. Every session's badge and pane read that snapshot.

Verified 2026-12-07: desktop-app Code-tab sessions do appear in `claude agents --json` as `kind: "interactive"`, each with its own `pid`, so one process hosts one session and per-session `session.state` is exact. If a future build hosts several conversations in one process, those cards fall back to "status unknown".

`$.store` is one JSON file per plugin, shared by every session under the user's config directory, with locked versioned writes and a 4 MiB cap; records for gone sessions are pruned so it stays small.

### Data sources (revised 2026-12-08 after the spikes)

1. **`claude agents --json --all`** (official): which sessions are *running* now: CLI `sessionId`, pid, cwd, kind, busy/idle. Running sessions only: after the desktop app restarts, desktop sessions not reopened are absent.
2. **Reporter records** (ours, in `$.store`): exact busy / waiting(+what) / idle for every session running the mod. Desktop sessions report `surface: null` and `isInteractive: false` at `session.start`, so the reporter never gates on those and reads the surface later (`session.attach` / `$.session.surfaces()`), defaulting to `desktop` when the session is in source 3.
3. **Desktop app session records** (undocumented, read-only, optional): one JSON file per desktop session at `~/Library/Application Support/Claude/claude-code-sessions/<account>/<org>/local_<id>.json`, with `sessionId` (`local_…`), `cliSessionId`, `title`, `cwd`, `lastActivityAt`, `lastTurnEdgeAt`, `isArchived`, `postTurnSummary.needs_action`, `interruptedAwaitingPerson`. Used for: keeping desktop sessions on the board when not running; the CLI-id → `local_` id map the jump needs; the desktop title. Parsed defensively: a missing folder, unreadable file or changed shape disables this source silently (noted once in the pane footer), and the board falls back to sources 1–2. The README states this dependency.

Identity: sessions are matched across sources by the CLI session id.

A desktop session found only in source 3 (not running) is shown if not archived and `lastActivityAt` is within the last 7 days: **Needs you** if `postTurnSummary.needs_action` is non-empty or `interruptedAwaitingPerson` is non-null, else **Done**; "finished … ago" from `lastTurnEdgeAt`. Never Working.

### Session record (written by the reporter)

```
{ sessionId, status: 'busy'|'waiting'|'idle', waitingFor?, lastTurnCompletedAt?, firstPrompt?, surface, updatedAt }
```

Stored one file per session under the plugin's shared data (via `$.store` or `$.fs` in a per-user folder; builder's call which, as long as every session of this user can read every record). `firstPrompt` (first ~500 chars of the first user prompt) feeds the theme classifier. `surface` gives the terminal / desktop / VS Code label.

### Status rules (pure function, unit-tested)

Inputs: the list entry (may be missing) and the record (may be missing or stale).

| Column | When |
|---|---|
| **Needs you** | record `status: waiting` (show `waitingFor`: "permission", "question"…), or list entry `state: blocked` (background) |
| **Working** | record `busy`, or list `status: busy` |
| **Done** | record `idle` after a completed turn; or a completed background session from `--all` |
| **Done, status unknown** | list says `idle` and there is no record (session started before the mod was installed, or the mod didn't load there). Card shows a "?" and the tooltip says why. |

The list wins on whether a session exists: a session that is not in the list is gone and drops off (records for gone sessions are cleaned up after 24 h). The record wins on *why* it is idle. A record older than the list's last change for that pid is treated as stale.

### Grouping (rows / sections)

- **Milestone 1: project.** The git repo root of `cwd` (via `git rev-parse --show-toplevel`, cached per path), else `cwd`. Display name: the folder's basename. Sessions in the desktop app's scratch workspaces (`…/Claude/scratch-workspaces/…`) group under **"No folder"**, since each has its own random folder.
- **Milestone 3: themes.** See below. The user toggles grouping: Project / Theme.

### Views

The pane draws differently by `e.props.placement`:

- **Dock (beside the chat): the inbox.** A list in board order: "Needs you (n)" expanded, "Working (n)", "Done (n)" collapsed. Toggle: status-first, or group-first.
- **Full (whole window): the board.** Three columns; rows are groups (swimlanes) with counts; collapsed rows for groups with nothing needing you. Opened with a "Board" button in the dock view or `/inbox board`.
- **Widget (minimized): counts only**, e.g. "2 need you · 3 working".
- **Status line:** "2 need you" when n > 0, cleared otherwise.

**Row (not a card):** session name and state-with-time on the first line ("waiting 12 min", "running 4 min", "finished 2 h ago"); theme or project, where it runs (desktop / terminal / VS Code / background) and any deadline on the second. For Needs you, a third line quotes **what it is waiting on**: the command or tool awaiting permission ("Allow `git push`?") or the question Claude asked, truncated to one line. Whole row clickable to open; snooze in a row menu.

**Look and feel (from the mockup critique, 2026-12-07):**
- Native to the Claude app: the app's own elements and theme colours only; no custom fonts or decoration.
- Dense rows separated by hairlines, not rounded cards; on the board, hairline column dividers, no filled wells.
- Colour carries meaning in one place: amber only for Needs you (header and the quoted question), red only for "due soon". Working and Done stay neutral grey.
- The quoted pending question is the one bold element.
- Board column widths weighted: Needs you widest, Done narrowest.
- Plain wording: state + time ("waiting 12 min"), "Open board", "Clear done"; no middle-dot meta strings.

**Native rendering choices (approved 2026-12-08, Task 7).** Mod panes draw only the app's elements, so four parts of the mockup map to the nearest native form:
1. **Row hairlines and board column dividers:** a `Box` can restyle a border but not add one. Rows are separated by spacing (`marginBottom`), grouping comes from the section headers, and board columns are separated by `columnGap`.
2. **Whole row clickable:** a `Button` holds only strings and `Text`. The session-name line is a plain `Button` (name plus dim state text); lines 2 and 3 sit beneath it.
3. **Unknown-status tooltip:** there are no tooltips. In the desktop app the `?` sits in a keyed `Box`, and a hidden `Box` with `hover: { display: 'flex' }` reveals the tooltip copy. On the terminal (no pointer) the copy is shown once as a dim footer line whenever any row is unknown.
4. **Row menu (snooze, Milestone 2):** there are no menus. Snooze is a small `Button` revealed on row hover in the desktop app. On the terminal it is always shown on Needs you rows.
Kept as approved: the amber-tinted background behind the quoted question (`Box backgroundColor`), `Text wrap="truncate-end"` for one-line cuts, column weights via `flexGrow` 3/2/1. The desktop-history footer shows only when `appSource === 'unavailable'`.

The reporter captures the pending question: on a permission prompt, the tool name and its command/path; on `AskUserQuestion`, the question text. Stored in the record as `waitingDetail` (≤ 200 chars), cleared when the state leaves `waiting`.

**Redesign: tabs (approved 2026-12-09, supersedes the section layout above).** The user found the first build plain and cluttered and picked direction C, refined. Native elements still; the rules on colour (amber only for Needs you, red only for due soon) and the quoted question stay.
- **Header:** no in-pane title (the pane's title bar already says `Agent inbox`). Right-aligned: a bell glyph Button (notifications on/off, `🔔` / `🔕`), a settings glyph Button (`⚙`, shows or hides one settings row: a `Group by` Select with Status, Project, later Theme) and `Open board`. Nothing else in the header.
- **Tabs:** one strip under the header, three Buttons in a filled Box: `N Needs you` (count amber), `N Working` (a small pulsing dot, an animated `Svg`, while N > 0; still when motion is reduced), `N Done`. A tab with no sessions reads just `Needs you`, `Working` or `Done`, with no `0`. No keyboard shortcuts or hotkey hints on the tabs. The selected tab is the filled one. The pane opens on Needs you if anything waits, else Working. The tab is per pane, not shared.
- **Row:** a tile (a small fixed `Box`, 3 cells by 1 row, top-aligned so it does not stretch with the row) holding the initial of the session's name (first letter or digit; `?` if none); the tint is one muted colour per project key, stable; sessions with no folder (key `none`) get a neutral low-alpha grey fill with dim ink. Then the name (the open Button) and the age on the right in short form (`12m`, `2h`, `2d`). Line 2, dim: project or theme (omitted for `No folder` sessions; grouped views keep their `No folder` group label), where it runs, a deadline tag. Line 3 by tab: Needs you, the quoted question on the amber tint; Working, the start of the first prompt; Done, the desktop app's one-line wrap-up of what finished (`turnWrapUp.description`), else nothing.
- **Hover:** pointing at a row swaps the age for a `Snooze` Select (`30 min`, `2 h`, `Until it changes`) on Needs you rows, and later a theme Select (Milestone 3). No action buttons at rest.
- **Done tab:** rows under dim `Today` and `Earlier` labels; `Clear done` at the bottom of the tab.
- **Snoozed:** a dim `N snoozed` Button at the bottom of the Needs you tab lists them, each with `Unsnooze`.
- **Empty tabs:** Needs you, `Nothing needs you.` plus a `Show working` Button when N Working > 0; Working, `Nothing is running.`; Done, `Nothing finished yet.` All empty keeps `No sessions running. Start one and it shows up here.`
- **Board (full):** the same rows in three columns (Needs you widest), each column headed like its tab; rows grouped by project (or theme) under dim labels, no collapsible lanes.
- **Widget:** unchanged, `2 need you, 2 working`.

**Theme controls (approved 2026-12-09, Task 11, tabs style).**
- **Row hover:** beside Snooze, a `Theme` Select (`Theme: <name>`) listing existing themes plus `New theme…`; picking `New theme…` swaps in an Input (placeholder `Theme name`, Enter saves). A hand-set theme is an override and always wins.
- **Settings row:** `Group by` gains `Theme`; `Re-theme all` (a dim plain Button, shown only when grouping is Theme) re-classifies every session that has no override.
- **Theme group label (grouping Theme):** the theme name, then its deadline tag (red `due in N days` / `due today` / `overdue` when within 3 days, else dim `due Mon D`). Hovering the label reveals `Set deadline` (or `Clear deadline` when one is set). `Set deadline` swaps in an Input with `Save` and `Cancel`; it accepts `Dec 20`, `20 Dec` and `2026-12-20` (next occurrence for month-day forms); anything else shows `Use a date like Dec 20.` A hand-set deadline wins over an extracted one.
- **Unsorted sessions:** group under `Not sorted yet` until the classifier answers; on a classifier failure the theme falls back to the project label.
- **Board (full):** same group labels and deadline tags in each column when grouping is Theme.

### Actions

- **Open:** jump to the session. The desktop app draws only `https:` links in mod panes, so Open is a `Button` that runs `open claude://claude.ai/epitaxy/<local_id>` through `$.process.run` (macOS; verified 2026-12-08 to switch the app's main window). The `local_` id comes from source 3. Sessions without one (terminal, background, or source 3 unavailable): copy `claude --resume <cli id>` and toast `Copied resume command`.
- **Snooze** a card for 30 min / 2 h / until it changes: it moves to the bottom and stops counting in the badge.
- **Clear finished:** hide all Done cards until they change.
- **Notify:** toast (and optional sound) when a session enters Needs you. On by default, toggleable.

Snoozes, cleared ids and settings are saved in `$.store` so they survive restarts.

### Auto-themes (milestone 3, the ML piece)

- For each session without a theme: call `$.model.complete({ model: 'haiku' })` with the session name, project and `firstPrompt`, the list of existing themes, and the user's rules. Ask for one theme name (reuse an existing one if it fits, else coin a short one). Parse strictly; on failure fall back to the project name.
- Cached per session in `$.store`; never re-classified unless the user asks ("Re-theme all").
- **User preferences skill (optional):** the user may write a skill, `~/.claude/skills/agent-inbox-themes/SKILL.md`, with plain-English rules ("Anything about Grab, interviews or CVs → Job hunt"). If it exists, the mod reads it and includes it in the prompt; if not, classification runs on defaults. The repo ships an example skill to copy. No setup is required.
- **Manual override:** move a card to another theme (menu on the card); an override always wins.
- **Deadlines on themes (like due dates on Jira epics):** the same Haiku call also extracts a due date if the session's name or first prompt mentions one ("Grab application due Jan 15"); none mentioned → no deadline. The user can set, change or clear a theme's deadline by hand (hand-set wins). Within each column, cards sort by their theme's deadline (soonest first, no deadline last), then by time in state; a theme due within 3 days gets a red "due in N days" tag.
- **Checking it (eval):** ~20 made-up sessions with obvious right answers (theme and, where stated, deadline), written by the builder, no real user data. A script reports accuracy and cost per session with and without the example preferences skill; a test fails if accuracy drops below a threshold. Results go in the README ("how I checked it").

### Testing

- Pure core in plain TypeScript (status merge, grouping, staleness, theme prompt building and parsing) with unit tests and fixture JSON captured from real `claude agents --json` output.
- UI tests with `claude plugin test` for the three placements, empty state and badge.
- `claude plugin validate` and `tsc` in CI (GitHub Actions).
- Theme eval as above (runs on demand, not in CI, since it calls a model).

### Milestones

1. **Board with status:** reporter, list polling, merge, dock + full + widget views, status badge, project grouping. Includes the Open spike.
2. **Inbox niceties:** notify, snooze, clear finished, surface labels.
3. **Auto-themes and deadlines:** classifier, cache, optional preferences skill, manual override, theme deadlines and deadline sort, eval.
4. **Ship:** README with screenshots/GIF, architecture diagram, one-line install via marketplace.json, public repo.

## Risks and things to verify first

1. **Jump to a desktop session.** Whether the desktop app opens a session from a `claude://` link clicked inside a mod pane, and the exact URL form. Spike before milestone 1's UI. Fallback: bring the app forward + show the session name; copy resume command.
2. **Mod loads in every session kind.** Confirm the reporter runs in desktop-app sessions, terminal sessions and background agents. Where it doesn't, those cards show "status unknown" (designed for).
3. **Shared store across sessions.** Confirm every session can read every other session's record (same config dir) and that concurrent writes are safe (one file per session avoids contention).
4. **Polling cost.** Only the leader polls: every 3 s while a pane is open, else every 15 s.

## Constraints

- TypeScript, Claude Code mod API (hooks module, `$` engine interface), no DOM/Node.
- macOS first; Claude desktop app + Claude Code ≥ current build (2.1.335).
- Angular commit messages; no Claude attribution in commits/PRs (user's global rules).

## Left to the builder

- `$.store` vs `$.fs` for records; file layout.
- Exact polling intervals, colours, icons, card layout details.
- Fixture capture and eval set construction method.
- Folder/module structure of the repo.

## Calls made by Claude (not yet confirmed by the user)

- Auto-themes and deadlines are in v1 as milestone 3, because they're the ML showcase. No project deadline was given, so milestones run in order; each ends in a working, committed state, so the user can ship after milestone 2 + 4 if time runs short.
- Deadlines attach to themes, not single sessions; "due soon" means within 3 days.
- Scratch-workspace sessions group under "No folder".
- Gone interactive sessions drop off the board instead of lingering in Done.
- Notifications on by default.
- Opened via `/inbox` + status-line badge.
- Subagents excluded; only real sessions get cards.
- Badge and notifications work with no pane open, via one elected poller per machine.

## Sidebar groups as themes (approved 2026-12-09)

- The leader reads the app's sidebar groups from `~/Library/Application Support/Claude/claude_desktop_config.json` (`preferences.epitaxyPrefs['dframe-group-scopes']`: `groups` and `assignments` keyed `code:<localId>`). This is the app's internal shape; anything unexpected means no groups.
- A chat in a group takes the group as its theme (`source: 'group'`), with no model call, and follows it when moved. A chat that leaves every group is sorted again.
- Superseded the same day: the app section wins, even over a pick made in the inbox. See "Sections" below.
- Haiku is offered the group names first, and the Theme picker lists them even before any session has them.

## Sections (approved 2026-12-09)

- The user-facing word for a theme is **section**, as in the app's sidebar ("Group and sort"). Group by offers Status, Section, Folder. The row picker is `Section`, with `New section…` and a `Section name` input; `Re-theme all` is `Re-sort all`. Code keeps `theme` internally.
- A chat in an app section starts in it and follows it. Superseded the same day: the inbox may move it anyway (a manual pick wins), and its picker then offers `Follow app section (<name>)` to go back in step.
- Chats in no app section (terminal, background, unfiled) get a section from Haiku or from the inbox picker. App section names are offered first.
