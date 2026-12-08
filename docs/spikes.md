# Spike findings (2026-12-08)

Claude Code 2.1.335 (bundled with the desktop app), macOS.

## Spike A: loads everywhere

**Result: yes.**

- Terminal (`claude --plugin-dir`): loads; `session.start` gives `surface: "terminal"`, `isInteractive: true`.
- Desktop app Code tab: loads; its pane is placed beside the chat (`$.ui.open` → `{ isPlaced: true }`). But `session.start` gives `surface: null`, `isInteractive: false`, because the app hosts sessions through the SDK. The reporter must not gate on either value.
- The PATH `claude` was 2.1.332, which rejects `session.state` ("is not an event"); use the app-bundled 2.1.335 binary for validate and test.
- Background (`claude agents` dispatched) sessions: not tested.

## Spike B: shared store

**Result: yes.** Both sessions wrote to one file, `~/.claude/plugins/store/agent-inbox_inline-<hash>.json`, and each status line counted both. The store file is keyed by plugin name and source: a `--plugin-dir` copy and a hot-reloaded dev copy share the `inline` file; an installed (marketplace) copy may use a different one, so every session must run the same install.

Caveat: the spike refreshed a session's timestamp only on `session.state`, so idle sessions dropped out after 10 minutes. The real reporter must not have this gap.

## Spike C: jump to a session

**Result: yes, by a button, not a link.**

- The desktop app draws `Link` elements in mod panes only for `https:` (and `http://localhost`) hrefs; `claude://` links render as plain text.
- The app registers the `claude:` URL scheme. Routes found: `claude://claude.ai/epitaxy/<local_id>` (the sidebar's session link), `claude://code/continue?session=…`, `claude://code/needs-input` (the app's "Sessions Waiting for You" entry), `claude://resume?session=<cli id>` (imports a CLI session).
- `open "claude://claude.ai/epitaxy/local_<id>"` switches the app's main window to that session (verified through the app's window layout). `code/continue` with a CLI session id is rejected ("code entry link invalid ?session").
- Desktop sessions have their own ids (`local_<uuid>`), different from the CLI `sessionId`. The map between them is in the app's per-session records (below).

## Other findings

- `claude agents --json` lists only *running* sessions. After the app restarts, desktop sessions not reopened are absent; background entries may carry `state` (e.g. `blocked`) instead of `status`.
- The desktop app keeps one JSON file per desktop session at `~/Library/Application Support/Claude/claude-code-sessions/<account>/<org>/local_<id>.json`, with `cliSessionId`, `title`, `cwd`, `lastActivityAt`, `lastTurnEdgeAt`, `isArchived`, `postTurnSummary` (`status_category`, `needs_action`) and `turnWrapUp.description`. Undocumented: used as an optional, defensively parsed source (spec "Data sources").
