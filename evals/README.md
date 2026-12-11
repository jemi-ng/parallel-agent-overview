# Section sorting eval

Agent Inbox asks Claude Haiku to put each session into a section (Job hunt, YouTube, and so on) and to pick out any deadline it states. This eval measures how often Haiku gets both right.

## What it measures

- **Section accuracy:** the share of cases where Haiku picks the expected section. Case doesn't matter, and a reply that can't be parsed, a null section, or a failed call all count as wrong.
- **Deadline accuracy:** of the cases where either the expected answer or Haiku's reply has a deadline, the share where the two dates are the same. Cases where neither has a deadline aren't counted, so a model that never finds a date can't score well by saying nothing.
- **Tokens:** input plus output tokens over all the calls in a run, as reported by `$.model.complete`. It shows "unavailable" if any answered call doesn't report its usage.

The set runs twice:

1. **Without rules**, to see what Haiku does from the session alone.
2. **With the example rules** in [`examples/agent-inbox-themes/SKILL.md`](../examples/agent-inbox-themes/SKILL.md), the same rules a new user starts from. The eval reads them from the plugin folder, not from your own rules file, so everyone's results are comparable.

Each prompt is built by `buildThemePrompt`, the same function the live classifier uses. It lists the five sections as existing ones, the way the live inbox lists sections already in use, so Haiku chooses among them.

## The cases

The 20 cases are in [`themes.ts`](themes.ts). They are **invented**: all the session names, prompts, companies and folders are made up for this eval, and none come from real sessions.

- 5 sections, 4 cases each: Job hunt, Agent inbox, YouTube, Home admin, Learning.
- 6 cases state a deadline in words ("due Friday", "by Monday", "due tomorrow", "by Dec 18", "by Jan 15", "due Jan 4"). They're all asked as of Wednesday 2026-12-09 (`EVAL_TODAY`), so each has exactly one right date.
- 3 cases are deliberately ambiguous, and only the example rules settle them:
  - a cover letter for a job at a YouTube channel: **Job hunt** ("cover letters go under Job hunt");
  - a thumbnail for the Agent Inbox demo video, in the `agent-inbox` folder: **YouTube** ("thumbnails go under YouTube");
  - "How long do I boil an egg?", named "Quick question": **Learning** ("quick one-off questions go under Learning").
- Some cases have no folder (`No folder`), as many real chats do.

The no-rules run is expected to miss some of the ambiguous cases. That gap is what the rules are for.

## How to run it

In any Claude Code chat with Agent Inbox installed, type:

```
/inbox eval
```

It makes 40 Haiku calls (20 cases × 2 runs, at most 4 at a time) and prints both runs: section accuracy, deadline accuracy, tokens, and each failure as `#n expected <section> (<date>), got <section> (<date>)`, numbered from 1 in the order of `themes.ts`.

The logic is a pure function, `runEval` in [`hooks/core/eval.ts`](../hooks/core/eval.ts), so the tests in `tests/eval.test.ts` run it against a scripted model without making any real calls.

## Pass bar

The last line is **PASS** when section accuracy *with the example rules* is at least **85%** (17 of 20), otherwise **FAIL**. The no-rules run is reported for comparison but doesn't count towards the bar.

## Results

Three runs on 2026-12-09 with Claude Code 2.1.335 and Haiku, each run by typing `/inbox eval` in a chat in the Claude desktop app.

| Run | Section accuracy, no rules | Section accuracy, example rules | Deadline accuracy (both) | Result |
|---|---|---|---|---|
| 1 | 95% (19/20) | 100% (20/20) | 100% (6/6) | PASS |
| 2 | 90% (18/20) | 100% (20/20) | 100% (6/6) | PASS |
| 3 | 90% (18/20) | 100% (20/20) | 100% (6/6) | PASS |

One run took about 8,100 tokens without rules and 16,100 with them, since the rules make each prompt longer.

**What missed without rules:**
- **#18, "Quick question" (boiling an egg):** coined a new section, Cooking, in all three runs. Only the rule "quick one-off questions go under Learning" decides it.
- **#11, "Agent Inbox demo thumbnail":** went to Agent inbox in two of three runs, following the folder name. The rule "thumbnails go under YouTube" decides it.

**What this says:**
- The example rules fixed every miss, and dates were never wrong.
- Only two of the three cases meant to be decided by rules actually needed them. Without rules, Haiku already filed the cover letter for a YouTube job under Job hunt every time. A harder set would add more cases where the folder and the topic disagree.
- 20 cases is small: one miss moves accuracy by 5 points. Read these numbers as a check that it works and a guard against regressions, not as a benchmark.
