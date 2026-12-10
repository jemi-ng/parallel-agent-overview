# Agent Inbox tab in Claude Usage Bar: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The inbox leader writes `~/.claude/agent-inbox/status.json`; Claude Usage Bar watches it and shows a `● N` badge plus a `Usage | Needs you` tab.

**Architecture:** Part 1 (tasks 1–3, `~/Developer/parallel-agent-overview`, branch `feat/agent-inbox-v1`) adds a pure status builder in `hooks/core/` and has the leader write it after each poll. Part 2 (tasks 4–8, `~/Developer/claude-usage-bar`, new branch `feat/agent-inbox-tab` off `main`) adds a parser, a file-watching `InboxStore`, the label badge and the tab.

**Tech Stack:** TypeScript/TSX Claude Code mod (`claude-code/testing` runner); Swift 5 / SwiftUI, macOS 14+, Command Line Tools only.

**Spec:** `docs/superpowers/specs/2026-12-10-usage-bar-inbox-design.md` (read it first; this plan argues from it).

## Global Constraints

- File: `~/.claude/agent-inbox/status.json`, `"version": 1`. Heartbeat: write at least every **20 s**; reader treats the file as live when `now − at < 60 s`.
- Wait tone: amber `#d97706` under 30 min, red `#dc2626` from 30 min. Ages `25 min`, `2 h`, `3 d`, rounded down, never under 1 min (same as `ageLabel` in `hooks/core/format.ts`).
- Usage bar: no notifications for inbox events; no dependencies; no `@State` macro (use small `ObservableObject`s); builds with `build.sh`.
- Never edit `~/.claude/settings.json` or other global config.
- Commits: Angular `type(scope): subject`, lowercase imperative, atomic. **No `Co-Authored-By` trailer, no "Generated with Claude Code" line.** Ask the user before any push.
- Inbox tests: `B="$HOME/Library/Application Support/Claude/claude-code/2.1.335/b86f1352acdc/claude.app/Contents/MacOS/claude"`, then `"$B" plugin test .` (273 pass today) and `"$B" plugin validate .` (28 pre-existing warning lines; no new ones). Usage bar checks: `./Checks/run.sh`.
- Claude can't see or drive the Claude app. Anything that needs the live inbox is checked by the user after `/reload-plugins`.

## Review Focus

1. **The status write fails** (no `HOME`, folder missing, `$.fs.write` throws): polling, notifications and the pane carry on unchanged. → test in Task 3.
2. **Names or questions with newlines or 500 characters:** the file holds them collapsed to one line; the row shows one truncated line. → test in Task 2 (collapse), Task 7 (`lineLimit(1)`).
3. **A file left from yesterday with sessions in `needs`:** no badge, tab greyed with "as of …", never shown as live. → check in Task 4.
4. **`at` in the future** (clock change): counts as live only up to 60 s ahead; further ahead is treated as stale. → check in Task 4.
5. **The folder or file is deleted while the app runs, then recreated:** the tab hides, then comes back without relaunching. → manual check in Task 5.

---

## Part 1: Agent Inbox writes the file (`~/Developer/parallel-agent-overview`)

### Task 1: Move the deadline lookup into core

**Files:**
- Create: `hooks/core/deadlines.ts`, `tests/deadlines.test.ts`
- Modify: `hooks/core/themes.ts` (move the `ThemeState` type here), `hooks/store.ts:39-45` (re-export `ThemeState` from core), `hooks/pane.tsx:337-341,358` (use the new functions)

**Interfaces:**
- Produces: `sectionOfSession(s: BoardSession, themes: ThemeState, projects: Snapshot['projects']): string | undefined` and `dueOfFor(themes: ThemeState, projects: Snapshot['projects']): (s: BoardSession) => string | undefined`, both in `hooks/core/deadlines.ts`. `ThemeState` exported from `hooks/core/themes.ts`.

- [ ] **Step 1: Write failing tests** in `tests/deadlines.test.ts`:
  - `sectionOfSession` returns the entry's `theme` for `source` `auto`/`manual`/`group`; for `fallback` returns `projects[id].label`, else `projectFor(cwd, null).label`; returns `undefined` with no entry.
  - `dueOfFor` returns `dues[section].due` for a session whose section has a due; `undefined` for a `{ cleared: true }` due and for no section.
- [ ] **Step 2: Run** `"$B" plugin test .`. Expected: the new tests fail (module not found).
- [ ] **Step 3: Implement** by moving the two inline lambdas from `draw()` verbatim in behaviour; `draw()` then uses `sectionOfSession(s, themes, snapshot.projects)` and `dueOf: dueOfFor(themes, snapshot.projects)`.
- [ ] **Step 4: Run** `"$B" plugin test .` and `"$B" plugin validate .`. Expected: all pass (273 + new), no new validate lines.
- [ ] **Step 5: Commit** `refactor(core): move the section deadline lookup out of the pane`.

### Task 2: Build the status content (pure)

**Files:**
- Create: `hooks/core/inbox-status.ts`, `tests/inbox-status.test.ts`

**Interfaces:**
- Consumes: `applyPrefs`, `Prefs` (`hooks/core/prefs.ts`); `sortRows` (`hooks/core/group.ts`); `openTarget` (`hooks/core/open.ts`); `waitingText`, `truncate` (`hooks/core/format.ts`); `dueOfFor` (Task 1).
- Produces:
  ```ts
  export type StatusRow = { id: string; name: string; since: number; project?: string; surface?: string }
  export type StatusNeed = StatusRow & { detail?: string; open: { kind: 'url' | 'copy'; value: string } }
  export type InboxStatus = { version: 1; at: number; needs: StatusNeed[]; working: StatusRow[]; done: number }
  export const HEARTBEAT_MS = 20_000
  export function buildStatus(snapshot: Snapshot, prefs: Prefs, dueOf: (s: BoardSession) => string | undefined, now: number): InboxStatus
  export function statusBody(status: InboxStatus): string   // JSON of everything except `at`
  export function shouldWrite(lastBody: string | null, lastAt: number, body: string, now: number): boolean
  ```

- [ ] **Step 1: Write failing tests** in `tests/inbox-status.test.ts` (use the `s(...)` helper style from `tests/prefs.test.ts`):
  - snoozed and cleared sessions are absent; a `needs` session marked done counts in `done`; a `done` reply after `reviewFrom` appears in `needs`.
  - `needs` order under `sortBy: 'deadline'`: due-soonest first, no-due last, ties oldest `since` first; under `'waiting'`: oldest `since` first.
  - `working` is oldest first; `done` is a number.
  - `open`: session with `localId: 'local_x'` → `{ kind: 'url', value: 'claude://claude.ai/epitaxy/local_x' }`; without → `{ kind: 'copy', value: 'claude --resume <id>' }`.
  - `detail`: permission prompt → `Allow npm test?` (via `waitingText`); falls back to `summary`; absent when neither; `"line one\nline two"` becomes `line one line two` and is capped at 200 characters.
  - `project` omitted when the label is `No folder`; `surface` omitted when null.
  - `shouldWrite`: true when `lastBody` is null; true when the body differs; false when the same and `now − lastAt < 20_000`; true at exactly `20_000`.
- [ ] **Step 2: Run** `"$B" plugin test .`. Expected: new tests fail.
- [ ] **Step 3: Implement** `buildStatus` from `applyPrefs(...).visible`, then `sortRows(needs, dueOf, now, prefs.sortBy)`. Map `openTarget` to `{ kind, value }`. Collapse `detail` with `truncate(text, 200)`.
- [ ] **Step 4: Run** `"$B" plugin test .`. Expected: all pass.
- [ ] **Step 5: Commit** `feat(core): build the needs-you status for the menu bar`.

### Task 3: The leader writes the file

**Files:**
- Create: `hooks/status-file.ts`
- Modify: `hooks/poller.ts` (`Loop` type and `tick`), `tests/poller.test.ts`, `README.md` (one short section: what the file is, where it lives, that it updates while Claude runs)

**Interfaces:**
- Consumes: Task 2's `buildStatus`, `statusBody`, `shouldWrite`; Task 1's `dueOfFor`; `readPrefs`, `readThemeState` (`hooks/store.ts`).
- Produces: `writeStatus($: any, snapshot: Snapshot, now: number, last: { body: string | null; at: number }): Promise<void>` (mutates `last` on success). Path: `` `${HOME}/.claude/agent-inbox/status.json` `` with `HOME` from `$.env.get('HOME')`, as `rulesPath` in `hooks/themes.ts` does.

- [ ] **Step 1: Check the fs contract.** Find `$.fs.write`'s options in the mod SDK types or docs (search the app bundle's `claude-code/testing` types for `fs.write`). Record in the commit body: does a write without `ifVersion` overwrite, does it create missing parent folders, and is there an `fs.mkdir`. If an overwrite isn't possible, **stop and tell the user**. If parent folders aren't created, create `~/.claude/agent-inbox` first with whatever the SDK offers.
- [ ] **Step 2: Write failing tests** in `tests/poller.test.ts`, mocking `fs.write` (and `fs.mkdir` if used) to record `{ path, text }`:
  - after a tick as leader, one write to `/Users/me/.claude/agent-inbox/status.json` whose JSON has `version: 1` and `at` equal to the clock.
  - a second tick 3 s later with nothing changed writes nothing; a tick 20 s after the last write writes again.
  - `fs.write` throwing doesn't stop the poll: the snapshot is still published and the next tick still runs (Review Focus 1).
  - a non-leader session never writes.
- [ ] **Step 3: Run** `"$B" plugin test .`. Expected: new tests fail.
- [ ] **Step 4: Implement.** Add `status: { body: string | null; at: number }` to `Loop`. In `tick`, after `pollOnce`, call `writeStatus` **whether or not** `next.error` (the snapshot keeps the last good sessions on error), inside its own `try/catch` that swallows. `writeStatus` reads prefs and theme state, builds, and writes only when `shouldWrite`.
- [ ] **Step 5: Run** `"$B" plugin test .` and `"$B" plugin validate .`. Expected: all pass, no new validate lines.
- [ ] **Step 6: Commit** `feat(inbox): write a needs-you status file for the menu bar`.
- [ ] **Step 7: User check.** Ask the user to run `/reload-plugins` in a chat. Then run `cat ~/.claude/agent-inbox/status.json` and `stat -f %Sm` on it twice, 25 s apart. Expected: valid JSON, and the modification time moves. Fold any fix into the Task 3 commit (`--fixup` + autosquash; never pushed yet).

---

## Part 2: Usage Bar reads it (`~/Developer/claude-usage-bar`)

Start with `git switch -c feat/agent-inbox-tab main`.

### Task 4: Parse the file and the pure helpers

**Files:**
- Create: `Sources/ClaudeUsageBar/Inbox.swift`
- Modify: `Checks/run.sh` (add `Sources/ClaudeUsageBar/Inbox.swift` to the `swiftc` line), `Checks/main.swift`

**Interfaces:**
- Produces (all in `Inbox.swift`, Foundation only, no SwiftUI so the checks compile):
  ```swift
  struct InboxRow: Decodable, Identifiable { let id, name: String; let since: Double; let project, surface: String?; let detail: String?; let open: InboxOpen? }
  struct InboxOpen: Decodable { let kind: String; let value: String }        // "url" | "copy"
  struct InboxStatus: Decodable { let version: Int; let at: Double; let needs: [InboxRow]; let working: [InboxRow]; let done: Int }
  enum WaitTone { case amber, red }
  enum Inbox {
      static let liveWindow: TimeInterval = 60
      static func parse(_ data: Data) -> InboxStatus?          // nil unless version == 1 and it decodes
      static func isLive(_ s: InboxStatus, now: Date) -> Bool  // |now − at| < 60 s (Review Focus 4)
      static func tone(since: Double, now: Date) -> WaitTone   // red from 30 min
      static func age(since: Double, now: Date) -> String      // "25 min" / "2 h" / "3 d"
      static func longestTone(_ s: InboxStatus, now: Date) -> WaitTone?  // nil when needs is empty
  }
  ```
  Times in the file are epoch **milliseconds**.

- [ ] **Step 1: Write failing checks** in `Checks/main.swift`, adding an `expectEq` helper for non-Double values:
  - `parse` on a good v1 sample → 2 needs, 1 working, `done == 5`; `"version": 2` → nil; truncated JSON → nil; missing optional fields → decodes.
  - `isLive`: `at` 59 s ago → true; 61 s ago → false; a sample with `at` 1 day ago and 2 needs → false (Review Focus 3); 2 min in the future → false.
  - `tone`: 29 min → amber; 30 min → red. `age`: 30 s → `1 min`; 25 min → `25 min`; 125 min → `2 h`; 50 h → `2 d`.
  - `longestTone`: needs at 5 min and 45 min → red; empty → nil.
- [ ] **Step 2: Run** `./Checks/run.sh`. Expected: compile error (types missing).
- [ ] **Step 3: Implement** with `JSONDecoder`.
- [ ] **Step 4: Run** `./Checks/run.sh`. Expected: every line PASS, exit 0.
- [ ] **Step 5: Commit** `feat(inbox): parse the agent inbox status file`.

### Task 5: InboxStore watches the folder

**Files:**
- Create: `Sources/ClaudeUsageBar/InboxStore.swift`
- Modify: `Sources/ClaudeUsageBar/Support.swift` (`AppPaths.inboxDir = ~/.claude/agent-inbox`, `AppPaths.inboxStatus = inboxDir/status.json`; **don't** create the folder), `Sources/ClaudeUsageBar/App.swift` (own an `InboxStore` as a second `@StateObject`; pass it to `PopoverView` with `.environmentObject` and to `MenuBarLabel`)

**Interfaces:**
- Consumes: Task 4's `Inbox.parse`, `Inbox.isLive`.
- Produces: `@MainActor final class InboxStore: ObservableObject { @Published private(set) var status: InboxStatus?; @Published private(set) var isLive: Bool; @Published private(set) var hasFile: Bool; init(live: Bool = true); func setForPreview(_ s: InboxStatus, live: Bool) }`

- [ ] **Step 1: Implement.**
  - `DispatchSource.makeFileSystemObjectSource` on the folder (`.write`, `.rename`, `.delete`). If Task 3 found in-place writes, also watch the file (`.write`, `.extend`, `.delete`, `.rename`) and re-open it after rename or delete.
  - If the folder doesn't exist, watch `~/.claude` for it to appear.
  - Debounce reads by 200 ms.
  - A 30 s `Timer` recomputes `isLive` and re-reads.
  - A missing file sets `hasFile = false, status = nil`. A malformed file keeps the last `status`.
  - `live: false` starts nothing (for `--render-preview`).
- [ ] **Step 2: Build** with `./build.sh`. Expected: builds with no warnings from the new file.
- [ ] **Step 3: Manual check (Review Focus 5).** With the app running and the inbox writing (or a hand-written sample with a fresh `at`), confirm in order:
  - Delete `~/.claude/agent-inbox`: within ~1 s `hasFile` goes false. Check it with a temporary `print` that is removed before the commit.
  - Restore the folder: within ~1 s it reads again.
  - Set `at` to 2 min ago: within 30 s `isLive` goes false.
- [ ] **Step 4: Commit** `feat(inbox): watch the agent inbox status file`.

### Task 6: Menu bar badge

**Files:**
- Modify: `Sources/ClaudeUsageBar/Views.swift` (`MenuBarLabel`, lines 11-99)

**Interfaces:**
- Consumes: `InboxStore` (Task 5), `Inbox.longestTone` (Task 4).
- Produces: `MenuBarLabel(store: UsageStore, inbox: InboxStore)`.

- [ ] **Step 1: Implement.**
  - When `inbox.isLive` and `needs` is non-empty, draw the whole label as one `NSImage`: today's ring(s) and %, then a gap, a 6 pt dot in the longest tone (`NSColor` from the hex values in Global Constraints), and the count in `labelColor` with the menu bar font. Extend `pairedImage` so it takes an optional badge rather than adding a third drawing path.
  - Otherwise the label is exactly today's. The ⚠︎ marker still shows.
  - Wrap the label in a `TimelineView(.periodic(from: .now, by: 60))` so the tone turns red on time.
- [ ] **Step 2: Build and look.** Run `./build.sh` and launch the app with a fresh sample file holding 2 needs (one 45 min old). Confirm `◔ 42% ● 2` with a red dot. Empty `needs` → today's label. Stale `at` → today's label. Ask the user to check against mockup B.
- [ ] **Step 3: Commit** `feat(views): show a needs-you badge beside the usage ring`.

### Task 7: The Needs you tab

**Files:**
- Create: `Sources/ClaudeUsageBar/InboxViews.swift`
- Modify: `Sources/ClaudeUsageBar/Views.swift` (`PopoverView` and `PopoverUIState`), `Sources/ClaudeUsageBar/PreviewRenderer.swift` (sample `InboxStore` plus a `--tab needs` option that renders the Needs you tab)

**Interfaces:**
- Consumes: Tasks 4–5.
- Produces: `struct NeedsYouView: View` (reads `InboxStore` from the environment); `enum PopoverTab { case usage, needs }` on `PopoverUIState`.

- [ ] **Step 1: Implement**, following mockup B and the spec's "Popover" section:
  - **Tab switch:** a `Picker(.segmented)` with `Usage` and `Needs you N`, shown only when `inbox.hasFile`. Today's sections stay as the Usage tab, untouched.
  - **Tab on open:** each time the popover appears (`onAppear` of the content), pick `.needs` if `isLive` and `needs` is non-empty, else `.usage`.
  - **Needs you rows:** at most 6, then `+N more`. Each row has a dot, the name with `lineLimit(1)`, the age in its tone, the detail with `lineLimit(1)`, and `project · surface` in tertiary text.
  - **Click:** `url` → `NSWorkspace.shared.open`. `copy` → `NSPasteboard`, and the row shows `Copied — paste in Terminal` for 2 s.
  - **Working section:** `Working · N`, up to 3 rows of name and age (not clickable), then `+N more · M done`.
  - **Live, nothing waiting:** `Nothing needs you · N working · M done`.
  - **Not live:** everything at 0.45 opacity, under `as of HH:mm · Claude isn't running`. Rows stay clickable.
- [ ] **Step 2: Render previews.** Run `./build.sh`, then render to `/tmp/inbox-usage.png` and to `/tmp/inbox-needs.png` (with `--tab needs`). Show both PNGs to the user beside mockup B, and change anything they ask before committing.
- [ ] **Step 3: Click check.** In the running app with a sample holding one `url` row (a real `local_…` id from the user's sidebar, or any `claude://` link) and one `copy` row:
  - The `url` row opens Claude.
  - The `copy` row puts `claude --resume …` on the clipboard (`pbpaste`) and shows the Copied line.
- [ ] **Step 4: Commit** `feat(views): add a needs you tab to the popover`.

### Task 8: Docs and PR

**Files:**
- Modify: `ARCHITECTURE.md` (diagram: add `status.json` → `InboxStore` → Views; pieces table: `Inbox`, `InboxStore`, `InboxViews`; data-on-disk: the read-only `~/.claude/agent-inbox/status.json`, owned by Agent Inbox; design decisions: two state objects and why; "where to start": the inbox tab), `README.md` (what the tab does, that it needs the Agent Inbox mod, and that it's hidden without it), `docs/screenshot.png` (re-render if the label changed)

- [ ] **Step 1: Write the docs.** Show the ARCHITECTURE.md diff to the user before committing (their rule).
- [ ] **Step 2: Run** `./Checks/run.sh` and `./build.sh`. Expected: all PASS, and the build succeeds.
- [ ] **Step 3: Commit** `docs: describe the needs you tab and the inbox status file`.
- [ ] **Step 4: Ask the user** before pushing `feat/agent-inbox-tab` and opening a PR titled `feat: add a needs you tab from agent inbox`. The description covers what changed, why, and how it was tested, with no attribution line.
