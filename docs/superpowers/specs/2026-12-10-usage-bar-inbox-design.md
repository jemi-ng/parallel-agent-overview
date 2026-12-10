# Agent Inbox in Claude Usage Bar: design

Date: 2026-12-10. Spans two repos: `~/Developer/parallel-agent-overview` (the Agent Inbox mod, TypeScript) and `~/Developer/claude-usage-bar` (SwiftUI menu bar app). Mockups: `.superpowers/mockups/inbox-layouts.html` in this repo (local only); option **B** is the chosen layout.

## Intent

The user wants to see which Claude Code sessions are waiting on them **without opening a chat and running `/inbox`**. They already keep Claude Usage Bar in the menu bar, so the inbox goes there instead of into a second menu bar app. Glance at the menu bar → know whether something needs you; click → see what; click a row → go to it.

## Goals

- The menu bar shows, at a glance, whether any session needs the user and how many.
- The popover lists the waiting sessions with what each is waiting for and for how long, and opens (or copies the resume command for) each one.
- What the usage bar shows matches what the inbox's Needs you tab shows: same sessions, same order, snoozed and cleared ones left out.
- Usage Bar stays as clean as it is today on quiet days.

## Non-goals

- No notifications from the usage bar. The inbox's leader already notifies "<name> needs you"; a second alert for the same thing is a failure.
- No actions beyond opening a session: no snooze, mark done, or answering from the menu bar.
- No inbox logic in Swift. The usage bar never decides what "needs you" means.
- Deadlines (section due dates) are not **shown** in v1, though they do set the order (see Part 1). *(Claude's call: keeps the row simple; the dot's colour comes from wait time only.)*
- Section headers in the menu bar list. It's always flat.

## Anti-goals

- The usage bar and the inbox disagreeing about what needs the user.
- The menu bar label growing on quiet days, or the Usage view changing.
- Stale counts shown as if live while Claude is closed.

## Approaches considered

1. **Inbox writes a status file; usage bar watches it.** *(Chosen.)* The leader already merges `claude agents`, its reporter records, the desktop app's session files, snoozes, clears and sorting into one view. Writing that view to a file keeps every rule in one place (TypeScript, already tested) and the menu bar shows exactly what the inbox shows.
2. **Usage bar runs `claude agents --json --all` itself.** Works without the inbox, but misses desktop chats' questions, snoozes and clears, and duplicates the "needs you" rules in Swift. Rejected: two inboxes that disagree.
3. **Usage bar reads Claude's own session files.** Same duplication, and those files are undocumented and change between versions. Rejected.

Within 1, how the usage bar notices changes: **watch the folder** (chosen; near-instant, idle otherwise) vs. polling every 2–3 s (simpler, but wakes the app all day).

Layouts (mockups A/B/C): A put the inbox above the usage sections, B uses tabs, C adds a second menu bar item. **The user chose B "for now".** The status file must not depend on the layout, so moving to A or C later only changes the views.

## Part 1: the status file (parallel-agent-overview)

**Where:** `~/.claude/agent-inbox/status.json`. *(Claude's call: on the inbox side, because the inbox owns the data and other tools can read it too. Session names and questions in a plain home-folder file are fine; the same text already sits in Claude's own files under `~/.claude`.)*

**Who writes it:** the leader, right after it publishes a snapshot (`pollOnce` in `hooks/poller.ts`), using the same prefs the board uses (`hooks/core/prefs.ts`).

**Shape (version 1):**

```json
{
  "version": 1,
  "at": 1796912000000,
  "needs": [
    { "id": "…", "name": "Fix flaky upload test", "detail": "Allow npm test?", "since": 1796910500000,
      "project": "photo-app", "surface": "desktop",
      "open": { "kind": "url", "value": "claude://claude.ai/epitaxy/local_…" } }
  ],
  "working": [
    { "id": "…", "name": "Migrate auth to passkeys", "since": 1796911300000, "project": "photo-app", "surface": "terminal" }
  ],
  "done": 5
}
```

- `needs`: sessions whose reviewed column (`reviewColumns`) is `needs`, minus snoozed (`isSnoozed`). **One flat list**, ordered by `sortRows` under the user's `sortBy` pref, with the **real deadline lookup**: soonest section deadline first, then longest wait (or the reverse under "Waiting"). *(User's decision.)* This matches the Needs you tab exactly under the default `status` grouping; under `theme`/`project` grouping the rows are the same but not split into sections, which is accepted.
  - The deadline lookup (`sectionOfSession` and `dueOf`, today inline in `draw()` in `hooks/pane.tsx`) moves into `hooks/core/` as a pure function of the snapshot and theme state, and the pane uses the moved version. The leader reads the theme state (`themes.themes`, `themes.dues`) when it builds the file. Tests cover deadline order, the `waiting` order, and the fallback-section rule.
- `detail`: the inbox's own question text (`waitingText`), else the desktop wrap-up `summary`, else omitted. Plain text, newlines collapsed.
- `project`: the project label from the snapshot's `projects`; omitted for "No folder".
- `surface`: as in `BoardSession` (`desktop`, `terminal`, `vscode`, `mobile`, or omitted when null).
- `open`: mapped from `openTarget` in `hooks/core/open.ts` (`{ kind: 'open', url }` → `{ kind: "url", value }`, `{ kind: 'copy', text }` → `{ kind: "copy", value }`): the `claude://` link for a desktop chat, `claude --resume <id>` otherwise.
- `working`: visible Working sessions, oldest first, same fields minus `detail` and `open`. Full list; the reader decides how many to show.
- `done`: count of visible Done sessions (cleared ones excluded).
- `at`: when the leader wrote the file. It is the liveness signal.

**When it's written:** whenever the content other than `at` changes, and at least every 20 s as a heartbeat even if nothing changed. The leader polls every 3 s (pane open) or 15 s otherwise, so a 20 s heartbeat means a healthy leader is never more than ~35 s old. *(Claude's call: writing "only when changed" alone would make a quiet, healthy inbox look dead.)*

**How it's written:** the mod's `$.fs.write`. The handoff notes only a create-once write (`ifVersion: 0`) is proven today; **the builder must confirm a plain overwrite works**, and whether it replaces the file in one step (temp file + rename) or writes in place. That affects the watcher in Part 2. If neither a rename nor an in-place overwrite is available, stop and raise it.

**Failure:** a failed write is ignored (logged at most); it never breaks polling or the pane. When the snapshot has an `error`, still write the last good data (the snapshot keeps the previous sessions on failure).

**Tests:** TDD with the mod's runner. Building the file content is a pure function (snapshot + prefs + now → status object) in `hooks/core/`, tested for: snoozed and cleared left out; marked-done needs become done; order follows `sortBy`; `open` per surface; heartbeat vs. change decision. One commit on `feat/agent-inbox-v1`, e.g. `feat(inbox): write a needs-you status file for the menu bar`.

## Part 2: Usage Bar reads it (claude-usage-bar)

### Reading

- `InboxReader` (style of `UsageClient`: stateless) parses `status.json` into a small `InboxStatus` value. Unknown `version` → treat as no inbox. Malformed → keep the last good value.
- `InboxStore`, an `ObservableObject` sibling to `UsageStore`, owns the watch and publishes `status: InboxStatus?` and `isLive: Bool`. *(Claude's call: a sibling rather than more fields on `UsageStore`, because its timing — sub-second, file-driven — has nothing to do with the 5-minute usage refresh. ARCHITECTURE.md's "one state object" decision gets updated to say two.)*
- Watch `~/.claude/agent-inbox/` with a `DispatchSource` for the folder (catches create and rename) and, if Part 1 writes in place, for the file itself (re-armed after each rename or delete). Re-read on any event, debounced ~200 ms.
- A 30 s timer re-checks liveness and re-reads; it also covers a missed event.
- **Live** = `now − at < 60 s`. Otherwise not live: Claude isn't running.
- **No file / folder** (inbox never installed): no tab, no badge; the app is exactly today's.

### Menu bar label

- Not live, or nothing in `needs`: unchanged.
- Live and `needs` non-empty: the existing label followed by a coloured dot and the count, e.g. `◔ 42% ● 2`. Dot colour from the **longest** wait: amber `#d97706` under 30 min, red `#dc2626` from 30 min (the inbox's `waitTone` rule).
- The menu bar won't colour a `Text`, so the dot must be drawn into the label image. In practice: when the badge shows, draw the whole label (ring(s), %, dot, count) as one `NSImage`, extending `pairedImage`; text stays `labelColor`. The ⚠︎ problem marker keeps working.
- Wait ages are recomputed at least once a minute so the dot turns red on time.

### Popover

- A segmented switch at the top: `Usage | Needs you N` (badge omitted at 0). Shown only when a status file exists.
- Each time the popover opens it picks its tab: **Needs you** if live and something waits, otherwise **Usage**. Within one opening the user's switch is respected.
- **Usage tab:** today's popover, unchanged.
- **Needs you tab** (mockup B):
  - One row per `needs` session: colour dot, name (one line, truncated), age right-aligned (`25 min`, `2 h`, `3 d`, rounded down, never under 1 min; amber/red as above), `detail` on the next line (one line, truncated), then `project · surface` in small tertiary text. Show at most ~6 rows, then "+N more". *(Claude's call on the cap.)*
  - Click: `url` → open it with `NSWorkspace`; `copy` → put `value` on the pasteboard and show "Copied — paste in Terminal" on that row for ~2 s.
  - Below a separator: "Working · N", up to 3 rows of name + running age (secondary colour, not clickable), then "+N more · M done".
  - Empty but live: one quiet line, "Nothing needs you · 3 working · 5 done".
  - **Not live:** the last data greyed out, headed "as of 10:42 · Claude isn't running"; rows still clickable (a desktop link still works). The menu bar badge is hidden.
  - Footer: the existing Refresh / settings / open / quit row. *(Claude's call: no "Open inbox" link — there's no way to open the inbox pane from outside Claude. Dropped from the mockup.)*
- `WindowFitter` already handles height changes between tabs.

### Preview and checks

- `--render-preview` gets sample inbox data and renders the Needs you tab too (a second PNG or a flag), so the user can review the real UI before it ships. The user's rule is mockup first; this is the real-UI check after the mockup.
- `Checks/`: parsing (good, unknown version, malformed), liveness at the 60 s boundary, dot tone at 30 min, age wording. `Checks/run.sh` compiles the new pure file(s) alongside.
- Update `ARCHITECTURE.md` (diagram, pieces table, data-on-disk table with the read-only inbox file, the state-object decision, "where to start") and the README.
- Work on a branch (e.g. `feat/agent-inbox-tab`), Angular commits, PR to `main`. Ask before pushing.

## Constraints

- Usage Bar: macOS 14+, builds with Command Line Tools only, no dependencies, no `@State` macro (small `ObservableObject`s instead).
- Inbox: after a change the user runs `/reload-plugins`; tests `"$B" plugin test .` and `"$B" plugin validate .` (see `HANDOFF-usage-bar.md` for `$B`).
- Never edit `~/.claude/settings.json` or other global config. Writing `~/.claude/agent-inbox/` is the mod's own new folder.
- Claude can't screenshot or drive the Claude app; the user checks the real UI and pastes screenshots.
- No `Co-Authored-By` trailers or "Generated with Claude Code" lines.

## Left to the builder

- Exact spacing and type sizes in the tab, matching the existing popover.
- Debounce and timer values within the ranges above.
- How the preview renderer exposes the second tab.
