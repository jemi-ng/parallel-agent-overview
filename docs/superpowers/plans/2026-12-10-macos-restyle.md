# macOS-style Restyle Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Restyle the inbox dock, board, widget and empty state in a macOS look: segmented tabs, a ⋯ settings panel with on/off lines, Mail-style rows (amber dot, bold name, icon for where the session runs) and a ring gauge for how long a session has waited.

**Architecture:** The new rules are pure functions: ages, wait tone and ring fill in `hooks/core/format.ts`, and SVG markup in a new `hooks/views/icons.ts`. The views in `hooks/views/` use them, with a text fallback on the terminal, where `Svg` is absent. Pane wiring in `hooks/pane.tsx` gains one handler (sort toggle) and loses none.

**Tech Stack:** TypeScript on the Claude Code mod API; tests with `claude-code/testing`.

**Spec:** `docs/superpowers/specs/2026-12-10-macos-restyle-design.md`

## Global Constraints

- Elements: `Box`, `Text`, `Button`, `Select`, `Svg` only. **A Button's children are strings and `Text` only**, so an Svg goes beside a Button, never inside it.
- `Svg` draws on the desktop only (`c.surface !== 'terminal' && c.E.Svg`, as `pulse()` checks). Every Svg has a terminal fallback named in its task.
- Amber (`warning`) only on Needs you. `error` for due soon and waits of 30 min or more.
- Wait thresholds: `warning` under 30 min, `error` from 30 min. The ring is full from 60 min.
- Ages read `N min` under 60, `N h` under 24 h, then `N d`; Done adds ` ago`. Under a minute is `1 min`.
- Copy, exactly: `Sort by waiting time`, `Off sorts by deadline`, `Notify when a session needs you`, `Open in every chat`, `Re-sort all sections`, `Nothing needs you right now`, `Show working`, `On`, `Off`.
- Tests: `B="$HOME/Library/Application Support/Claude/claude-code/2.1.335/b86f1352acdc/claude.app/Contents/MacOS/claude"`, then `"$B" plugin test .` (both surfaces) and `"$B" plugin validate .` with no more than the current 21 type warnings.
- Angular commits, lowercase subject, no Claude trailer. TDD: watch each test fail first.

## Review Focus

1. **A wait of exactly 30 min** is `error`, and **exactly 60 min** shows a full ring and `1 h`. The test goes in Task 1 (`waitTone and ringFill at the edges`).
2. **An `isUnknown` Needs-you session** gets no gauge and keeps its `?`. The test goes in Task 2 (`unknown needs row: no gauge, keeps ?`).
3. **The terminal** draws no Svg anywhere, but still shows the `●` dot, the number and every setting's `On`/`Off`. Tests go in Tasks 2 and 3 (the terminal surface runs every views test).
4. **A narrow dock (24 columns)** still fits a Needs-you name, cut with `…`, beside the gauge. The existing test `long names and questions stay one line, cut with … in a narrow dock` is kept and updated in Task 2.
5. **Pressing the ⋯ button twice** closes the panel, and the settings open state survives a remount, as today. The existing Group by test is rewritten in Task 3 to assert both.

---

### Task 1: Ages, wait tone, ring fill and the SVG builders

**Files:**
- Modify: `hooks/core/format.ts` (replace `shortAge`; `stateLabel` stays for the notifications)
- Create: `hooks/views/icons.ts`
- Test: `tests/format.test.ts`, new `tests/icons.test.ts`

**Interfaces:**
- Produces, in `hooks/core/format.ts`:
  - `ageLabel(since: number, now: number, column: Column): string`, giving `'25 min'`, `'2 h'`, `'3 d'`, or `'40 min ago'` for Done.
  - `waitTone(since: number, now: number): 'warning' | 'error'`
  - `ringFill(since: number, now: number): number`, from 0 to 1, minutes / 60 capped at 1.
- Produces, in `hooks/views/icons.ts`, each returning an `<svg>` source string (the same form as `PULSE_SVG`):
  - `dotSvg(hex: string): string`, an 8×8 circle.
  - `ringSvg(fill: number, hex: string): string`, 22×22: a track circle at 25% opacity of `hex` and an arc from 12 o'clock.
  - `surfaceSvg(kind: 'desktop' | 'terminal' | 'VS Code' | 'background', hex: string): string`, 14×14.
  - `TONE_HEX: Record<'warning' | 'error', string>`, giving `{ warning: '#d97706', error: '#dc2626' }`.

- [ ] **Step 1: Write the failing tests**
  - `format.test.ts`:
    - `ageLabel units`: 0 min gives `1 min`; 25 min gives `25 min`; 59 min gives `59 min`; 60 min gives `1 h`; 150 min gives `2 h`; 25 h gives `1 d`; Done at 40 min gives `40 min ago`; Done at 50 h gives `2 d ago`.
    - `waitTone and ringFill at the edges`: at 29 min, `warning`; at 30 min, `error`; `ringFill` gives 0.5 at 30 min, 1 at 60 min, 1 at 90 min, and 0 when `since === now`.
    - Delete the `shortAge` tests.
  - `icons.test.ts`:
    - `ringSvg draws an arc in proportion`: `ringSvg(0.5, '#dc2626')` contains `#dc2626`; its arc's `stroke-dasharray` first value is half the circumference, rounded to 1 decimal.
    - `ringSvg(0, …)` draws no arc.
    - `surfaceSvg` returns a different source for each of the four kinds.
    - `dotSvg` contains its hex.

- [ ] **Step 2: Run the tests and check they fail**

  Run: `"$B" plugin test .`
  Expected: the new cases fail (`ageLabel`, `waitTone`, `ringFill` and `icons.ts` are missing).

- [ ] **Step 3: Implement them in `format.ts` and `icons.ts`**

  Ring: radius 9 and stroke 2.5, so the circumference is 2π·9 ≈ 56.5. The arc is `stroke-dasharray="{fill·56.5} 56.5"`, rotated −90°, with round caps.

- [ ] **Step 4: Run the tests and check they pass**

  Run: `"$B" plugin test .`
  Expected: all tests pass. The views still compile because `row.tsx` is switched over in Task 2. So in this task, keep `shortAge` exported until Task 2 removes its last use.


- [ ] **Step 5: Commit**

  ```bash
  git add hooks/core/format.ts hooks/views/icons.ts tests/format.test.ts tests/icons.test.ts
  git commit -m "feat(views): add wait gauge, age and surface icon helpers"
  ```

### Task 2: Mail-style rows

**Files:**
- Modify: `hooks/views/row.tsx` (`row`, `tile` becomes `rowIcon`, `detail`, `groupLabel`, `themeLabel`; drop `QUESTION_TINT` and `shortAge`)
- Modify: `hooks/core/format.ts` (delete `shortAge`)
- Test: `tests/views.test.tsx`, `tests/format.test.ts`

**Interfaces:**
- Consumes: `ageLabel`, `waitTone`, `ringFill`, `dotSvg`, `ringSvg`, `surfaceSvg` and `TONE_HEX` from Task 1.
- Produces: `row(c, s, cols, o)` keeps its signature. Each `TILE_TINTS` entry gains `hex: string`, the ink's colour for SVG; `NEUTRAL_TILE` gets `hex: '#8a8a8a'`.

Row layout, left to right, a `Box` row with `columnGap={1}`:
1. **Dot cell**, 1 column. On Needs you: desktop `<Svg source={dotSvg(TONE_HEX.warning)} width={8} height={8} alt="Needs you">`; terminal `<Text color="warning">●</Text>`. Otherwise an empty 1-column Box.
2. **Icon cell**, 2 columns. Desktop: `surfaceSvg(where, tint.hex)` when `surfaceLabel(s)` isn't null, else empty. Terminal: empty.
3. **Text column**, `flexGrow={1} width={0}`:
   - **Line 1:** the open Button with `name`, plus the `?` when unknown, then, on Working and Done, the age right-aligned and dimmed. The name is `<Text weight="semibold">` inside the Button on Needs you, plain elsewhere.
   - **Line 2:** on Needs you, `waitingText(s)` as a normal-colour Text, with no tint band; on Working, the first prompt, dimmed; on Done, the wrap-up, dimmed.
   - **Line 3, dimmed:** the folder (as `project` today), then where it runs **on the terminal only**, then the due tag (as today), with the hover pickers on the right as today.
4. **Gauge cell**, only on Needs-you rows that aren't `isUnknown`: a column holding the ring (desktop: `<Svg source={ringSvg(ringFill(...), TONE_HEX[tone])} width={22} height={22} alt={...}>`, skipped when `cols < 40`) above `<Text color={tone}>{ageLabel(...)}</Text>`. On the terminal, only the Text.
- **Name width:** `cols − dot 2 − icon 3 − gauge (age.length + 1 on Needs you, else on line 1) − unknown 2 − 1`, at least 4.
- **Section labels** (`groupLabel`, `themeLabel`): a leading `▾ ` Text, the label at `weight="medium"`, dimmed. The left padding lines up with the text column: `dot 2 + icon 3 + inset`.

- [ ] **Step 1: Update and add the failing tests in `views.test.tsx`**
  - **`a row: …` test:** Needs-you row `push-fix` (waiting 12 min) shows `Fix the push hook`, `Allow git push?` and `12 min` (`warning` colour). No text `F` tile and no `12m`. On the desktop an `Svg` with `alt` `Needs you`; on the terminal a `●` Text with `color` `warning`.
  - **New `a needs row waiting 30 min or more is red, with a full-enough ring`:** set `push-fix` `since` to NOW − 45 min; expect `45 min` with `color` `error`. On the desktop the gauge `Svg` `source` contains `#dc2626`.
  - **New `unknown needs row: no gauge, keeps ?`:** a `needs` session with `isUnknown: true` has a `?` and no `Svg` whose `alt` starts `Waiting`.
  - **`Working rows show the first prompt; Done rows the wrap-up line`:** additionally, the Working row shows `5 min` dimmed, and Done `done-1` shows `2 h ago`.
  - **`long names and questions stay one line, cut with … in a narrow dock` (24 columns):** the name still ends in `…`, and the desktop draws no ring `Svg` (cols < 40).
  - **`line 2 says where the session runs; nothing when unknown`:** becomes the terminal check: `terminal` or `desktop` shows on the terminal's line 3, and on the desktop no such word appears but an icon `Svg` does.
  - **Section labels:** in the Group by Theme and project tests, the labels are found with a leading `▾ ` (update the regexes).
- [ ] **Step 2: Run the tests and check they fail**

  Run: `"$B" plugin test .`
  Expected: the updated and new row tests fail. Note which ones in the ledger.
- [ ] **Step 3: Implement the row layout above in `row.tsx`, and delete `shortAge` and its tests**
- [ ] **Step 4: Run the tests and validation and check they pass**

  Run: `"$B" plugin test .` then `"$B" plugin validate .`
  Expected: all pass, with 21 warnings or fewer.
- [ ] **Step 5: Commit**

  ```bash
  git add hooks/views/row.tsx hooks/core/format.ts tests/views.test.tsx tests/format.test.ts
  git commit -m "feat(views): draw mail-style rows with a dot, icon and wait gauge"
  ```

### Task 3: Segmented tabs and the ⋯ settings panel

**Files:**
- Modify: `hooks/views/inbox.tsx` (`header`, `settings`, `tabs`, `InboxOpts`), `hooks/views/board.tsx`, `hooks/pane.tsx` (opts)
- Test: `tests/views.test.tsx`

**Interfaces:**
- Produces: `InboxOpts.onToggleSort: () => Promise<void> | void`, which flips `sortBy` between `'deadline'` and `'waiting'` through `changePrefs`, so demo keeps it in the chat. `onSortBy` is removed.
- Produces: `switchLine(c, key: string, label: string, isOn: boolean, onPress: () => unknown, hint?: string)` in `inbox.tsx`. One `plain` Button, `label={`${label}, ${isOn ? 'on' : 'off'}`}`, with Text children: the label, then right-aligned `On` (`color="success"`) or `Off` (`dimColor`). The hint is a dimmed Text line under it, outside the Button.

Layout:
- **Top row, dock:** a `Box` row: the tabs (as today: a filled strip, the selected tab `variant="secondary"`, the others `plain`, labels from `headingParts`), with the pulse removed from the strip; then, pushed right with `flexGrow`, `<Button key="toggle-settings" plain>⋯</Button>`. **No bell.**
- **Top row, board:** the same ⋯ at the right of a row above the column headings; no tabs.
- **Settings panel**, when open: a `Box` column with `borderStyle="round"` and `paddingX={1}`, holding:
  1. `switchLine(c, 'toggle-sort', 'Sort by waiting time', sortBy === 'waiting', o.onToggleSort, 'Off sorts by deadline')`
  2. A `Group by` row: a dimmed label, then a segmented strip of three Buttons, keys `group-status`, `group-theme` and `group-project`, labels `Status`, `Section` and `Folder`. The selected one is `variant="secondary"`, the others `plain`, all calling `o.onGroupBy`.
  3. `switchLine(c, 'toggle-notify', 'Notify when a session needs you', prefs.notify, o.onToggleNotify)`
  4. `switchLine(c, 'toggle-auto-open', 'Open in every chat', prefs.autoOpen, o.onToggleAutoOpen)`
  5. When grouping by Section: `<Button key="retheme-all" plain>Re-sort all sections</Button>`

- [ ] **Step 1: Rewrite the failing tests**
  - **`dock header: …`** becomes `dock top row: tabs and ⋯ only, no bell`. Expect `toggle-settings` with text `⋯`, no `toggle-notify` until the panel opens, and no `🔔`.
  - **`the bell toggles notifications`** becomes `Notify line toggles notifications`: open ⋯, press `toggle-notify`, and expect `prefsIn().notify` to be `false` and the line's text to include `Off`.
  - **`settings shows Group by; …`:** press `group-project` and expect `prefsIn().grouping` to be `'project'`. Then press ⋯ twice to close and reopen. Remount and the panel is still open; press ⋯ and it closes.
  - **`settings shows Sort by; …`:** press `toggle-sort`. Expect `prefsIn().sortBy` to be `'waiting'`, the line to show `On`, and the reorder as before. Press it again and expect `'deadline'`.
  - **`settings toggle Open in every chat`:** use the `toggle-auto-open` switch line.
  - **`in demo, the bell and settings change this chat only…`:** use the new keys. Expect `mem.has('prefs')` to stay `false`.
  - **`Group by Theme: … Re-theme all`:** expect `retheme-all` with text `Re-sort all sections`.
  - **`a wide dock keeps the bell, settings, …`:** becomes the ⋯ and panel on the board.
- [ ] **Step 2: Run the tests and check they fail**

  Run: `"$B" plugin test .`
  Expected: the rewritten tests fail on the missing keys and copy.
- [ ] **Step 3: Implement `switchLine`, the panel, the top rows and `onToggleSort` in `pane.tsx`; remove `SORT_OPTIONS`, `onSortBy` and the bell**
- [ ] **Step 4: Run the tests and validation and check they pass**

  Run: `"$B" plugin test .` then `"$B" plugin validate .`
  Expected: all pass, with 21 warnings or fewer.
- [ ] **Step 5: Commit**

  ```bash
  git add hooks/views/inbox.tsx hooks/views/board.tsx hooks/pane.tsx tests/views.test.tsx
  git commit -m "feat(views): add segmented tabs and a settings panel behind ⋯"
  ```

### Task 4: The empty state, the widget and the README

**Files:**
- Modify: `hooks/views/inbox.tsx` (`needsTab`), `hooks/views/widget.tsx`, `README.md`
- Test: `tests/views.test.tsx`

**Interfaces:**
- Consumes: `ageLabel` and `waitTone` from Task 1.
- Produces: `nextDeadline(c: ViewCtx): { label: string; text: string; isSoon: boolean } | null` in `inbox.tsx`. It returns the soonest `dueLabel` across the sections of visible sessions.

- [ ] **Step 1: Write the failing tests**
  - **`empty tabs say so; Needs you offers Show working`:** with no Needs-you sessions, expect `Nothing needs you right now`, then `2 working`, then `Show working`. Seed `themeDue` for `Beta work`, and expect `Next deadline: Beta work, due Dec 20`.
  - **`widget: counts only`** becomes `widget: dot, need count and longest wait`. With the fixture (longest Needs-you wait 12 min), expect the `widget-open` Button's text to contain `● 2 need you` and `longest 12 min`. With nothing waiting, `2 working` and no `●`.
- [ ] **Step 2: Run the tests and check they fail**

  Run: `"$B" plugin test .`
  Expected: the two rewritten tests fail.
- [ ] **Step 3: Implement them.** The widget is one `plain` Button with Text children: `<Text color="warning">● {n} need you</Text>`, then a dimmed `, longest {age}`. The age is coloured with `waitTone` when it's 30 min or more.
- [ ] **Step 4: Run the tests and validation and check they pass**

  Run: `"$B" plugin test .` then `"$B" plugin validate .`
  Expected: all pass, with 21 warnings or fewer.
- [ ] **Step 5: Update the README.**
  - Commands and settings table: replace the `🔔 / 🔕`, `⚙ Group by`, `⚙ Sort by`, `⚙ Re-sort all` and `⚙ Open in every chat` rows with `⋯` rows naming each line's exact copy.
  - "Use it": rewrite the widget bullet to `2 need you, longest 25 min`.
  - Row description: replace "tile" wording with the dot, icon and gauge.
  - Screenshots are retaken by the user later; leave the image links.
- [ ] **Step 6: Commit**

  ```bash
  git add hooks/views/inbox.tsx hooks/views/widget.tsx README.md tests/views.test.tsx
  git commit -m "feat(views): show the next deadline when nothing waits and the longest wait in the widget"
  ```

- [ ] **Step 7: Check it in the app.** The user runs `/reload-plugins` and `/inbox demo`, then pastes screenshots of the dock (Needs you and Working), the open ⋯ panel, the board and the widget.
