# Agent Inbox

**See which of your Claude Code sessions is waiting on you, from a pane inside the Claude desktop app.**

When you run many Claude Code sessions at once, it's hard to tell which one is stuck on a permission prompt or a question, which is still working, and which has finished. Agent Inbox is a Claude Code mod that lists every local session in one pane beside your chat, sorted into **Needs you**, **Working** and **Done**, and grouped into sections like the app's sidebar. Click a session to jump to it.

- **Exact status, not a guess.** Every session reports its own state, so "waiting on you" and "finished" are told apart. When the inbox can't know, it says so.
- **Every kind of session.** Desktop app Code tab, terminal and `claude agents` background sessions, on one list.
- **Sorted for you.** Sessions follow your app sidebar sections. The rest are sorted by Claude Haiku, steered by plain-English rules you write.
- **No separate app.** It's a mod: it lives in the Claude app's own panes and status line.

### Two views inside the Claude app

**The inbox** docks in a side pane beside your chat, one tab at a time: Needs you, Working or Done. Open it with `/inbox`, or click the small widget each new chat shows.

<p align="center"><img src="docs/screenshots/group-by-section.png" width="440" alt="The inbox in a side pane, grouped by section with the settings panel open: Job hunt due in 2 days, Photo app due Dec 20"></p>

**The board** shows all three columns across the whole window. Open it with `/inbox board`, or the expand button in the inbox's title bar.

![The board: Needs you, Working and Done columns, rows grouped by section, with deadlines](docs/screenshots/board.png)

**In the menu bar too (optional).** Agent Inbox itself lives only inside the Claude app. To see what waits from the Mac menu bar, also install the separate [Claude Usage Bar](https://github.com/jemi-ng/claude-usage-bar) app: it shows a `● 2` badge and an Agents tab next to your Claude usage limits.

## Install

Requires the Claude desktop app on macOS, or Claude Code 2.1.335 or later in a terminal. Check with `claude --version`, and update with `claude update`. Older versions answer `/inbox` with `Unknown command`.

At the prompt of a terminal Claude Code session:

```
/plugin install agent-inbox --marketplace jemi-ng/parallel-agent-overview
```

Answer `y` to add the marketplace, then press Enter to install at the user scope. The mod is active in that session straight away, and in every session you start after, including the desktop app's Code tab.

From a shell instead:

```sh
claude plugin install agent-inbox --marketplace jemi-ng/parallel-agent-overview
```

In the desktop app, where `/plugin` doesn't run: click **+** next to the prompt box, then **Plugins**, **Add marketplace** with `jemi-ng/parallel-agent-overview`, then **Add plugin**.

## Use it

- **The widget.** Each new chat opens a small Agent inbox widget with a dot, the count and the longest wait, like `2 need you, longest 25 min` (or `3 working` when nothing waits). Click it to open the inbox. Turn this off with **Open in every chat** in settings.
- **Rows.** Each row has an amber dot when it needs you, an icon for where the session runs, a bold name, and how long it has waited at the right, like `25 min`: amber under 30 min, red from 30. Ages read `25 min`, `2 h`, `3 d`; Done adds `ago`.
- **`/inbox`** opens the inbox beside the chat. It opens on the Needs you tab if anything is waiting, else on Working.
- **`/inbox board`** opens the board: the same sessions in three columns across the whole window. The expand button in the inbox's title bar does the same.
- **The status line** shows `N need you` while anything is waiting.
- **Click a session's name** to jump to it. Desktop sessions switch the app's main window to that chat. Terminal and background sessions can't be switched to, so the inbox copies `claude --resume <id>` and shows `Copied resume command`.

Each row shows the session's name and how long it has been in its state. Under that: the folder behind a small folder icon in the row icon's colour (a trailing `/` on the terminal; left out when its header already names it), where it runs (desktop, terminal, VS Code, background) and any deadline. Then, by tab:

- **Needs you:** what it's waiting on, such as `Allow npm test?` for a permission prompt, or the question Claude asked. A reply with no question shows its wrap-up line.
- **Working:** the start of the first prompt.
- **Done:** the desktop app's one-line wrap-up of what finished, when there is one.

**Every reply waits for you.** When Claude finishes a reply, the session moves to Needs you and stays there until you hover it and press **Mark done**. Ask it something again and it goes to Working, then back to Needs you when Claude replies. Replies that finished before you first opened this version count as done.

Hover a row to mark it done, snooze it (`30 min`, `2 h`, `Until it changes`) or move it to another section.

## How it works

```mermaid
flowchart LR
  subgraph every["Every Claude Code session"]
    R["Reporter hooks<br/>session.state, tool.call,<br/>turn.complete, prompt.submit"]
  end
  R -- "this session's record" --> S[("Shared store<br/>one file per plugin")]
  subgraph leader["One session: the leader"]
    P["Poller<br/>holds the lease"]
  end
  A["claude agents --json --all<br/>(running sessions)"] --> P
  D["Desktop app session records<br/>(read-only, optional)"] --> P
  S -- "records" --> P
  P -- "snapshot" --> S
  S -- "snapshot" --> V["Inbox pane, board,<br/>widget, status line"]
```

**Reporter.** The mod runs in every session where it's installed. On each state change it writes that session's record to the plugin's shared store: busy, waiting (and on what) or idle, the first prompt, and where the session runs. It has no timers; it writes only when something happens.

**Leader and lease.** Polling from every session would repeat the work and send duplicate notifications, so the sessions elect one leader. The leader holds a lease in the store, taken with a versioned compare-and-set write, renewed every 10 seconds and lapsing after 25. When the leader's chat closes, another session takes over. The lease also carries a code version: a leader running older code gives way at once to a session that has loaded newer code, so an upgrade never leaves an old poller in charge.

**Poller.** The leader runs `claude agents --json --all` every 3 seconds while an inbox is open somewhere (open panes send a heartbeat), else every 15 seconds. It merges that list with the reporter records and with the desktop app's own per-session records, which give each desktop chat its title, its link and its wrap-up. It then writes one snapshot that every pane, widget and status line reads. Only the leader sends the `<session> needs you` notification and sorts new sessions into sections. Records of sessions gone for over 24 hours are pruned.

**Status.** The session list decides whether a session exists; the reporter record decides why it's idle.

| Tab | When |
|---|---|
| Needs you | The record says it's waiting (a permission prompt or a question), a background session is blocked, the desktop app says the latest reply asks you something, or a reply finished since you last marked the session done. |
| Working | The record or the session list says it's busy. |
| Done | It's idle and you marked it done after its last reply. |
| Done, with `?` | It's idle and has no record, so the inbox can't tell finished from waiting. The `?` says why on hover in the app, and in a footer line in a terminal. |

**Status file.** After each poll the leader also writes `~/.claude/agent-inbox/status.json`, so apps outside Claude can show what waits without opening a chat. The [Claude Usage Bar](https://github.com/jemi-ng/claude-usage-bar) menu bar app reads it. The file holds the Needs you list in the inbox's order (with each session's question and how to open it), the Working list and the Done count. It leaves out snoozed and cleared sessions, the same as the inbox. It's rewritten when something changes, and otherwise about every 30 seconds, and `at` says when. The file is only written while a Claude Code session is running, so an `at` older than a minute means the inbox isn't updating.

A desktop chat that isn't running stays on the list for 7 days, unless it's archived. It's in Needs you if the app marked it as needing action, else in Done, and never in Working.

The decision logic is pure TypeScript in [`hooks/core/`](hooks/core), unit-tested against fixtures. The hooks around it only read and write.

## Sections

**Group by** in the inbox settings (**⋯**) offers **Status**, **Section** and **Folder**. Folder is the session's git repository, else its working folder. Chats in the desktop app's scratch folders, temp folders or your home folder go under **No folder**. Each group sits under a header on a light grey band, with its name and how many sessions it holds. Press a header to fold the group (▾ turns ▸) and again to open it; groups open again when the pane reloads.

A session's section comes from, in order of precedence:

1. **Your pick in the inbox.** Hover a row and choose from **Section**, or pick **New section…** and type one. A pick always wins.
2. **Its app sidebar section.** A chat in one of the desktop app's sidebar sections starts in that section and follows it when you move the chat in the sidebar. If you've picked something else in the inbox, the picker offers **Follow app section (<name>)** to go back in step.
3. **Claude Haiku.** Every other session (terminal, background or unfiled) is sorted by Haiku from its name, folder and first prompt. Haiku is offered your app section names first and reuses an existing section when one fits. Each session is sorted once and cached, and shows under **Not sorted yet** until Haiku answers. If a session says too little to tell what it's about, it goes under its folder's name. If the call fails, it also goes under its folder and is tried again later, up to 3 times.

**Rules.** Type `/inbox rules` to create your rules file at `~/.claude/skills/agent-inbox-themes/SKILL.md`, copied from [the example](examples/agent-inbox-themes/SKILL.md). Write one plain-English rule per line, such as "Video scripts, thumbnails and channel ideas go under YouTube." Haiku reads them for every session it sorts. With no file, Haiku sorts on its own judgement.

**Deadlines.** When a session's name or first prompt states a deadline ("due Friday", "by Jan 15"), Haiku extracts it and sets it on the section. By default, sessions sort by their section's deadline, soonest first. Turn on **Sort by waiting time** in settings (**⋯**) to put the session blocked on you longest first; its section moves to the top. Within 3 days the tag turns red (`due in 2 days`, `due today`, `overdue`). Hover a section header for **Set deadline** or **Clear deadline**. Set deadline opens a month calendar: click a day, or type a date like `Dec 20`, `20 Dec` or `2026-12-20`. A deadline you set or clear by hand wins over an extracted one.

**Re-sort all sections** (in settings, when grouping by Section) clears every section you didn't pick by hand, so Haiku sorts those sessions again with your current rules.

## Evaluation

How often does Haiku put a session in the right section and find its deadline? [`evals/`](evals/README.md) holds 20 invented sessions across 5 sections: 6 state a deadline, and 3 are deliberately ambiguous so that only the example rules settle them. `/inbox eval` runs the set twice, without rules and with the example rules, using the same prompt builder as the live inbox.

Three runs with Claude Code 2.1.335 and Haiku:

| | No rules | Example rules |
|---|---|---|
| Section accuracy | 90–95% (18–19 of 20) | 100% (20 of 20) in all 3 runs |
| Deadline accuracy | 100% (6 of 6) | 100% (6 of 6) |
| Tokens per run | about 8,100 | about 16,100 |

Without rules, Haiku missed two ambiguous cases. It filed "How long do I boil an egg?" under a new section, Cooking, in every run. In two of three runs it filed a video thumbnail made in the `agent-inbox` folder under that folder's section, not under YouTube. The rules fixed both. The third ambiguous case didn't need rules, so a harder set would add more cases where the folder and the topic disagree.

20 cases is small: one miss moves accuracy by 5 points. Treat these numbers as a sanity check and a guard against regressions, not as a benchmark. The scoring is a pure function, tested against a scripted model, so `claude plugin test` checks it without making model calls.

## Commands and settings

| Command or control | What it does |
|---|---|
| `/inbox` | Open the inbox beside the chat |
| `/inbox board` | Open the board in the whole window |
| `/inbox rules` | Create your sorting rules from the example, or say where they are |
| `/inbox eval` | Run the section eval (40 Haiku calls) |
| `/inbox demo` | Show made-up sessions in this chat, for a tour or screenshots; again to go back. Section, deadline and settings changes apply in that chat only; nothing is saved |
| **⋯** | Open or close the settings panel |
| **⋯** > **Sort by waiting time** | On: longest blocked first. Off (hint: `Off sorts by deadline`): soonest deadline first |
| **⋯** > **Group by** | Status, Section or Folder |
| **⋯** > **Notify when a session needs you** | On or off (on by default) |
| **⋯** > **Open in every chat** | Open the widget when a chat starts (on by default) |
| **⋯** > **Re-sort all sections** | Shown when grouping by Section: sort again every session you didn't place by hand |
| Row hover: **Mark done** | Move a Needs you session to Done until it changes again, such as when Claude next replies |
| Row hover: **Snooze** | Leave Needs you and the badge for 30 min, 2 h, or until it changes |
| Row hover: **Section** | Move the session to a section, or back with **Follow app section** |
| **Clear done** | Hide the finished sessions until they change again |

Settings, snoozes and sections are kept in the plugin's store, so they survive restarts.

## Limitations

- **Status unknown.** Sessions started before you installed the mod, or where it didn't load, have no reporter record. They show in Done with a `?`, because idle could mean finished or waiting. Restart or resume such a session to get its exact status.
- **First prompt for older sessions.** The first prompt is captured as it's sent, so for a session started before install the inbox keeps the first prompt it saw after install. Haiku also has the session's name, which usually carries the topic.
- **It reads the desktop app's internal files.** Desktop chat titles, links, wrap-ups and sidebar sections come from undocumented files under `~/Library/Application Support/Claude/`. They're only read, never written, and parsed defensively. If the folder can't be read, the inbox falls back to `claude agents` and the reporter and says so in the pane's footer. If the app changes their shape, those details quietly drop out: plain names, no jump to the chat, no section sync.
- **Jumping to a session needs the macOS desktop app.** It opens the app's own `claude://` link to the chat. Terminal and background sessions get their resume command copied instead.
- **One install for all sessions.** The shared store is tied to how the plugin was installed. Sessions running another copy (say, a `--plugin-dir` dev copy) don't see each other.
- **Background sessions are lightly tested.** Their status comes from `claude agents` alone, without a reporter record.
- **Model calls cost tokens.** Each session outside an app section is sorted once by Haiku, at most 5 per poll. Re-sort all sections sorts them again.
- **It can't answer prompts.** The mod API can't respond to another session's permission prompt or question, so the inbox takes you to the session instead.

## Development

The code is TypeScript on the Claude Code mod API: a hooks module in [`hooks/`](hooks), with the pure logic in [`hooks/core/`](hooks/core) and the views in [`hooks/views/`](hooks/views). Tests are in [`tests/`](tests).

```sh
claude plugin validate .   # the manifest, the marketplace file and the hooks module
claude plugin test .       # unit and UI tests, on the terminal and desktop surfaces
```

Both need Claude Code 2.1.335 or later; earlier builds reject the `session.state` event. The engine writes the mod API's types to `.claude-plugin/types/` (git-ignored), which `tsconfig.json` points your editor at. `validate` reports type problems as warnings; a few strict-mode type warnings remain in `hooks/core/themes.ts` and the tests.

To run a working copy, add its folder as a marketplace and install from it:

```sh
claude plugin marketplace add /path/to/parallel-agent-overview
claude plugin install agent-inbox --marketplace /path/to/parallel-agent-overview
```

A plugin installed from a folder marketplace is read straight from that folder, so after an edit `/reload-plugins` picks it up with no reinstall. For a single session, `claude --plugin-dir /path/to/parallel-agent-overview` works too. Keep one install at a time: two copies keep separate stores.

The design spec and the spikes that tested its assumptions are in [`docs/`](docs).

## Prior art

- **The Claude desktop app's own session list.** The sidebar lists Code sessions, and the app has its own list of sessions waiting for you. Agent Inbox adds terminal and background sessions, the Working and Done split, sections and deadlines.
- **`claude agents`.** Claude Code's Agent View lists running sessions in the terminal. Agent Inbox uses its JSON output as the record of which sessions exist.
- **[agent-center](https://github.com/caaarlxs/agent-center)** (and [ayanguas's fork](https://github.com/ayanguas/agent-center)): a local macOS dashboard for Claude desktop sessions, with controls to answer, resume and stop them. Its clear columns inspired the board view.

## Help

Found a bug or have an idea? [Open an issue](https://github.com/jemi-ng/parallel-agent-overview/issues).

## License

[MIT](LICENSE)
