---
name: agent-inbox-themes
description: Theme rules read by the Agent Inbox mod when it sorts Claude Code sessions into themes. Not something to run directly.
---

# Agent Inbox theme rules

Agent Inbox sorts each session into a theme, like an epic in Jira. The rules below are passed along when it does. Write them in plain English, one per line.

- Anything about job applications, interviews, CVs or cover letters goes under Job hunt.
- Video scripts, thumbnails and channel ideas go under YouTube.
- Fixes and features for the same app go under that app's name, not under Bugs or Features.
- Quick one-off questions go under Misc.

## Editing these rules

- Add, change or delete lines above. Name the theme you want, exactly as it should appear.
- Keep each rule short. A few clear rules work better than many vague ones.
- Chats you put in a group in the app's sidebar take that group as their theme, so you don't need rules for them. Rules help sort the rest, and the group names are offered first.
- Rules only apply to sessions that haven't been sorted yet. To sort every session again, open the inbox settings, set Group by to Theme and press Re-theme all. Themes you set by hand stay as they are.
