# macOS-style restyle

## Why

The inbox works, but it looks like a terminal list that was moved into a window. It mixes a colour emoji bell with a monochrome gear, uses letter tiles that repeat the name, and shows waits as bare `25m`. You chose a look based on macOS's own triage lists (Mail, Reminders): it should feel like it belongs on a Mac and show who's waiting on you before you read a word. This is a look-only change: no new behaviour.

## Goals

- **Waiting sessions stand out like unread mail:** an amber dot and a bolder name, only on Needs you.
- **How long each has waited, at a glance:** a small ring gauge plus `25 min` on Needs-you rows.
- **A calmer top bar:** segmented tabs and one small **⋯** button. Every setting lives in one panel behind it.
- **Sort is an on/off line:** "Sort by waiting time", where off means deadline.
- **The same idea everywhere:** the dock, the board, the widget and the empty state.

## Non-goals

- Collapsible sections, row selection, copy buttons and stuck-session detection. These are behaviour, so they're for a later round.
- A floating menu. The mod API can't draw over the list, so the settings panel opens inline.
- Changes to sorting, grouping, snoozing, deadlines or the stored prefs.

## Anti-goals

- **Amber anywhere but Needs you.** Amber must keep meaning "waiting on you".
- **A broken terminal.** The terminal surface has no `Svg`, so every desktop-only touch needs a text fallback that still reads well.
- **Colour as the only signal.** The ring's fill and the number carry the wait too, and the dot comes with a bolder name.

## Constraints

- **Elements:** only the mod API's `Box`, `Text`, `Button`, `Select` and `Svg`. Text has `weight` (`regular`, `medium`, `semibold`, `bold`), `color` (theme keys) and `dimColor`. Box has `backgroundColor`, `borderStyle`, `borderColor`, `width` (a number or a string) and padding and margin, but no corner radius. `Svg` draws on the desktop only. The existing `pulse()` shows the fallback pattern.
- **Colours:** theme keys only. `warning` (amber) is for Needs you; `error` (red) is for due soon and waits of 30 minutes or more. The existing raw tints (`QUESTION_TINT`, the tile fills) may stay where nothing else works.
- **Tests:** `claude plugin test .` must pass on both surfaces (desktop and terminal), and `plugin validate` must add no new type warnings (21 now).

## Approaches considered

We compared three mockups:

1. **Polish.** The current layout with glyph tiles, `waiting 25m` coloured text and `!`/`?` marks. Familiar, but still busy, and the glyphs were a guess about the app's font.
2. **Wait meter** (the frontend-design pass). Underlined text tabs and a thin bar under each Needs-you name. Distinctive and calm, but taller rows and less familiar.
3. **macOS native (chosen).** Segmented tabs, Mail-style rows with an amber dot and bold name, an icon column for where the session runs, collapsible-looking section headers and ring gauges.

You picked 3, then moved the Sort pop-up into a **⋯** settings panel with on/off lines.

## The design

### Top bar (dock and board)

- **Tabs:** a segmented control, three Buttons in one filled `Box`: `Needs you 2`, `Working 3`, `Done 3`. The selected one is the filled native button; the rest are plain. The Needs you count is `warning` when above 0. The pulsing dot moves out of the strip. Working's count is enough, and the pulse stays on the board's Working heading.
- **⋯:** a plain one-glyph Button at the right end of the same row (the API draws a one-glyph plain Button as a control). It opens and closes the settings panel. It replaces both the bell and ⚙.
- **Board:** the same ⋯ sits at the right of the board's top row. The board keeps its three column headings; there are no tabs on the board.

### Settings panel (opened by ⋯)

The panel is inline under the top bar, a bordered Box, one setting per line, with the label on the left and the control on the right:

| Setting | Control | Notes |
|---|---|---|
| Sort by waiting time | Switch line | Dim hint under the label: "Off sorts by deadline". Writes `sortBy` `'waiting'` / `'deadline'`. |
| Group by | Segmented: Status, Section, Folder | Replaces the Group by Select. |
| Notify when a session needs you | Switch line | Replaces the bell. Writes `notify`. |
| Open in every chat | Switch line | Replaces the "Open in every chat: on" button. |
| Re-sort all sections | Plain action button | Only while grouping by Section, as today. |

A **switch** is one `plain` Button that spans the whole line (your pick, option 1): the label on the left, then `On` in `success` green or `Off` dimmed on the right, all as Text children. Pressing anywhere on the line flips it. It's text only, so it draws the same on the desktop and the terminal. Its accessible `label` names the setting and its state, such as "Sort by waiting time, on". No switch SVG: a Button can't hold one, and a picture of a switch beside it would look pressable when it isn't.

### Rows

Columns, left to right: **dot**, **icon**, **text**, **gauge**.

- **Dot:** an amber dot on Needs-you rows only (an 8 pt circle SVG; `●` in `warning` on the terminal). Other rows leave the column empty, so text lines up.
- **Icon:** where the session runs, as a small monochrome SVG: terminal, desktop, VS Code or background (cloud). On the terminal: nothing, and line 3 names it instead (below). This replaces the letter tile. The folder colour moves to the icon's tint, so projects stay told apart.
- **Text:**
  - Line 1, the name: `semibold` on Needs-you rows, `regular` elsewhere.
  - Line 2: on Needs you, the question (in quotes) or the permission prompt, in normal colour; on Working, the first prompt, dimmed; on Done, the wrap-up, dimmed.
  - Line 3, dimmed: the folder when not grouped by Folder, then where it runs, in words ("photo-app, terminal"). The desktop leaves out where it runs, because the icon already shows it.
  - Due tags stay on section labels, as today.
- **Gauge:** on Needs-you rows only. A ring SVG, 22 pt, that fills toward 60 minutes; `warning` below 30 minutes, `error` from 30 on. Under it, `25 min` in the same colour. On the terminal, only the number shows, in the same colour.
- **Ages elsewhere:** Working shows `23 min` (dimmed, right-aligned on line 1); Done shows `40 min ago` (dimmed). Ages use `min`, `h` and `d` units (`2 h`, `3 d`), which fixes the old "finished 50 h ago".
- **The question tint:** the amber `QUESTION_TINT` band behind line 2 goes away. The dot and bold name carry the state, and the band was a second amber shape on every row.
- **Hover pickers** (snooze, section) keep working as today, on the right on hover.

### Section labels

A dim, `medium`-weight label: `Photo app`, with the due tag right-aligned on the same line (`Due Dec 18`; red with a `!` when due within 3 days, as today). The Set/Clear deadline hover buttons stay. A ▾ is drawn before the label for the macOS look; it isn't pressable in this round.

### Empty states

- **Needs you, nothing waiting:** "Nothing needs you right now", then dimmed "N working" when any are, then "Next deadline: <section>, due <when>" when one exists, then a **Show working** button (as today).
- **No sessions at all:** unchanged copy.

### Widget

One line: an amber dot, `2 need you`, then `longest 25 min` right-aligned in the gauge's colour. With nothing waiting: `3 working`, no dot. Pressing it opens the inbox, as today.

### Removed

- The bell button, the ⚙ button and the settings row of Select and Button.
- The tile letter.
- The footer line with the sort and group.
- The amber question band.

## Settled after the builder check

- **Button children:** a Button can hold only strings and Text. So SVGs (dot, icon, gauge) sit beside the Button that opens the session, never inside it. The session name stays the press target, as today.
- **Tabs:** the selected tab is the native button and the rest are `plain`, as the tabs are drawn now. The segmented Group by uses the same build.
- **Widget:** a `●` Text in `warning` inside the widget's Button; no SVG.
- **Wait:** the session's `since`, the same age rows show now. `N min` under 60, then `N h`, then `N d`. The ring is full from 60 min. An `isUnknown` session gets no gauge and keeps its `?`. The widget's "longest" is the largest wait among visible Needs-you sessions.
- **Icon:** from `surfaceLabel(s)`, drawn in the folder tile's ink colour (grey for No folder). Unknown runner: an empty icon column.
- **Settings panel:** session-only open state on `toggle-settings`, as now; shown on the dock and on the board. Switches write `sortBy` (on = `'waiting'`), `notify` and `autoOpen`. The hint is fixed text.
- **Tests:** rewrite existing assertions to the new text (`25 min`, `2 h`, no bell or ⚙). Ring fill, age format and icon choice are pure functions with unit tests.
- **Small details:** ▾ is a plain Text on every surface. Narrow and terminal widths keep the current truncation; the removed tile frees its 3 columns.

## Left to the builder

- **SVG drawing:** the exact SVG markup for the dot, icons and ring, following `PULSE_SVG` (inline `source` strings, neutral colours passed in). The icon tint can be the folder tile's existing colour.
- **Element keys:** keep existing keys where a control keeps its job (`toggle-settings` becomes the ⋯ button; `toggle-notify` and `toggle-auto-open` become switch lines). New keys: `toggle-sort`, and `group-<value>` for the segmented Group by.
- **Narrow docks:** under 40 columns, the gauge may drop the ring and keep the number.
