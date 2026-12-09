# Sort by: deadline or waiting time

## Why

You want to pick what matters right now. Sometimes that's whatever is due soonest. Sometimes it's the agent that has sat blocked on you the longest. Today the inbox has only one order (deadline first), so a session stuck for an hour can sit below one due next week.

## What changes

A **Sort by** Select in ⚙ settings, next to Group by, with two options:

- **Deadline** (the default, and the order the inbox has today).
- **Waiting time.**

The choice is saved in prefs like Group by, so it survives restarts and applies to every pane: the dock, the board and the snoozed list.

```
⚙  Group by [Section ▾]   Sort by [Waiting time ▾]   Re-sort all   Open in every chat: on

 2 Needs you  · 3 Working   3 Done
   Photo app    due Dec 18          <- holds the longest wait, so it comes first
 F Fix flaky upload test       41m
   Allow npm test?
   Job hunt     due in 2 days
 D Draft cover letter          11m
   "Which of the two roles should I lead with?"
```

## How each mode orders things

| | Deadline (today) | Waiting time |
|---|---|---|
| Needs you rows | soonest deadline, then longest wait | longest wait first |
| Working rows | soonest deadline, then longest running | longest running first |
| Done rows | soonest deadline, then **most recent** | most recent first |
| Groups (Section, Folder) | soonest deadline, then most Needs you, then name | groups with something waiting first, by their longest Needs-you wait; then groups with something running, longest-running first; then groups with only finished sessions, most recent first. Ties fall back to Deadline order |

"Wait" is how long the session has been in its current state (`since`), the same number as the row's age.

Each dock tab groups only its own sessions, so on the Working tab sections rank by their longest-running session, and on the Done tab by their most recent finish. On the board, groups are ranked across the whole pool, so they still line up across its columns. A section moves up as soon as one of its sessions has waited longer than the current top one.

## Decisions

- **Groups reorder too (option A, your pick).** The longest blocker always shows at the top. The cost is that sections move around as waits change. The alternative was option B: rows reorder inside each section, but sections keep their deadline order. It was dropped because the oldest blocker could sit far down the list.
- **Done is most recent first in both modes (my call).** Today Done breaks ties oldest first, which buries what just finished. This is the only change to Deadline mode.
- **Default stays Deadline (my call),** so nothing moves for anyone until they choose Waiting time.

## Approaches considered

1. **A `sortBy` pref, handled in `hooks/core/group.ts` (chosen).** `sortRows` and `groupSessions` take the mode, and `parsePrefs` reads it with Deadline as the fallback. The rule stays pure and gets unit tests, like the rest of `core/`.
2. **Sort in the views.** Fewer signature changes, but the order would be split across `row.tsx` and `inbox.tsx` and couldn't be tested without drawing. Rejected.
3. **A quick toggle in the header, not in ⚙.** Faster to flip, but the header is already crowded (see the UI suggestions). It can move there later if you find you switch often.

## Not in scope

- Colouring long waits amber or red, and the `waiting 11m` wording. Those are separate suggestions.
- Any other sort keys (name, folder).

## Left to the builder

- In demo, Sort by follows the same rule as Group by. There's an open nit about demo writing real prefs; fix both together or neither.
- Tests: core ordering for both modes and all three columns, the group order in Waiting time, `parsePrefs` fallback, and one view test that the Select shows and changes the pref.
