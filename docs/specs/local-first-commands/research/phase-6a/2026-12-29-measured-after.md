# Phase 6a: measured after the read work (2026-12-29)

Source of record, do not edit. CRM on a copy of its hub, 71 worktrees, 551 specs. Release 2.132.0 and the branch took turns, four runs each, medians in ms, load 5 to 7.

| Command | 2.132.0 | Branch |
|---|---|---|
| `list` | 2130 | 923 |
| `plan show content-lead-funnel` | 5247 | 904 |
| `plan show academy-ballroom-migration` | 1556 | 710 |
| `plan revise content-lead-funnel` (preview) | 5182 | 970 |

Six of them at the same moment: 2.3 to 6.3 s before, 1.2 to 1.5 s after. So under heavy load they are still over a second.

29 answers (`plan show --json`, `ready --order`, `list`, `board ready`) were compared with 2.132.0 and are the same.

| What it was | Saved |
|---|---|
| `git status` of two waiting folders beside every command | about 1000 in list, 700 in show |
| Previews asked GitHub for branches, PRs and a commit | 3300 where a spec has a branch and no shared one |
| All paths searched per spec for questions and PR documents | 130 to 200 |
| Two walks through the history for one "no" | about 250, only for such a branch |

Tried and taken out: only the specs around the named one (40 to 100), `design.md` and `technical.md` left unread (0), `Intl` objects made when used (1).
