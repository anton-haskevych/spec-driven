# Saves and Starts Never Get Stuck: Design

The plan Anton approved on 2026-12-30: https://claude.ai/artifact/FVG55bgJEPkMaNycAhpDKv

## Problem

A tool notes where it was, and goes on later only when the folder is still at exactly that commit. Agents commit all the time. So a save that was cut short never finishes, a lane reports documents that didn't arrive, a conflict can't be settled while the agent works on, and a worker that merged main is sent home. What was tried and counted: [wave 0](research/2026-12-30-wave-0-why-saves-and-starts-get-stuck.md).

**Readers.** The agents that run the commands, in Claude Code and Codex. They see only the lines a command prints and their guide, and they do what the last line says. Anton reads what they report.

## How a save works

```
look     fetch main. What did this folder change that main lacks?
           nothing ───────────────► send the branch if it has commits, done
record   those documents become one commit, noted in the branch. No file changes
merge    add them to the newest main
           same lines changed ────► nothing is sent, "run spec.ts resolve-docs"
send     one push with branch and main, one answer for each
           both arrived ──────────► done
           main moved, or a "no" ─► look at origin. Ours is there: done.
                                    Somebody was faster: from the top, up to 5 times
           no answer ─────────────► look at origin. Still unknown: "not saved yet"
```

The next save starts at the top. It needs nothing from the one before, because the record in the branch and the history of main say what arrived.

**On main** a named save waits in the queue and leaves by itself, as today. Only a conflict or a rule that says no waits for somebody, and its session hears of it.

**A conflict** is settled in a side folder. The agent may go on in its own folder meanwhile. The result goes to main. The agent's folder gets it when nothing is in the way.

**A worker** that merged the newest main takes its phase.

## What agents read

| When | Line |
|---|---|
| Everything arrived | `Remote: pushed feat/x (+2) · docs → main 6fdfbfa · behind main 3` and `published 4 files to main (6fdfbfa): …`, as today |
| Documents arrived, the branch may not move | `Remote: docs → main 6fdfbfa` and `feat/x stays here: <the rule's own words and way out>` |
| Branch arrived, main didn't | `Remote: pushed feat/x (+2)` and `publish-docs: documents not saved yet, main moved 5 times. Run this again.` |
| No answer | `publish-docs: not saved yet, GitHub didn't answer. Your work is committed here. Run this again.` |
| GitHub or a project hook says no | `publish-docs: not saved, <its own reason>.` |
| Same lines changed | `publish-docs: diverged on main in <files>; docs not on main — run spec.ts resolve-docs <spec>`, as today |
| Lane, documents didn't arrive | `Merged back: … (+2)` and `merge-back: documents not on main yet, <reason>. Run merge-back <spec> --push again.` |
| Queue, on main | `<spec> saved here, not sent yet. It goes out by itself.` |
| Queue needs somebody (news line) | `<spec>: main changed the same lines in <files>. Your version is kept. Run spec.ts resolve-docs <spec>` |
| Conflict settled, the folder has newer edits in the same lines | `Resolved: docs on main (6fdfbfa). Your folder keeps its own text for now. The next merge of main brings it.` |

A line says "pushed", "published" or "docs → main" only for what origin has. "Saved here, not sent yet" is the one wording for "only on this computer".

## Decisions

| Decision | What we chose | Rejected alternative | Why |
|---|---|---|---|
| What a save remembers | Nothing. The branch records the document commit, and ancestry shows whether main has it | Keep the notes and start over when HEAD moved | 15 lines make all 9 failures recover, but the notes stay and the next command copies them. They came back three times in eight days |
| | | Name the source commit in a trailer on main | Needs a search through main, and `git merge origin/main` still needs the record |
| When the branch records it | Before sending | After main took it, as today | That is the third push. A cut there leaves the branch in conflict with its own earlier save |
| How it leaves | One push, one answer per ref | Main first, then the branch | Two trips, and one more place to be cut |
| | | `--atomic` | A lost race on main would hold back the branch |
| | | Main's queue, in the background | The conflict would show after the agent left |
| Leases on branch and main | A plain push. It refuses anything that isn't a fast-forward | `--force-with-lease` as today | It switches off Git's own check, which the code then rebuilds by hand |
| A "no" from origin | Look at origin before believing it, in the one place every push passes | A list of phrases | GitHub words a lost race differently from local Git, and nobody noticed for weeks |
| Conflict fixes | Side folder and settling on main stay (`decision-docs-conflict-resolved-on-main`). Its commits are the only record | Settle in the agent's folder by merging main | Brings main's code in without the project's checks |
| The result in the agent's folder | A real merge when nothing is in the way, else later | Lay main's files over the folder, as today | Undoes what the agent wrote meanwhile |
| Failed saves in the queue | Try again. Hold a conflict and a rule's "no" | Hold everything that isn't a missing answer, as today | A held one blocks later saves, closing and giving back a phase, and nobody is told |
| Worker start | Branch and required merges are checked. The noted commit goes | "At least that commit" | No incident asks for it |
| Where the guard runs | Real Git on every pull request | The simulator | It would need a make-believe Git with history, contents and merging first |
| What sends documents | One function, and the lint names every file that may push | A rule in the guide | Whoever adds a command shouldn't have to know |

## Edge cases

- **Rebase or amend after a save:** the record can be gone. The next save uses the plain merge base. At worst it asks once to settle a conflict with the branch's own text.
- **Commit and save at the same moment:** the commit fails once with `cannot lock ref 'HEAD'` and works the second time. As today.
- **Another computer pushed to the branch:** documents reach main. The branch stays with `feat/x has commits on origin that this folder lacks. Merge origin/feat/x here.`
- **The project's push hook fails:** nothing leaves, and the line shows the hook's reason.
- **An older plugin version on the same Mac:** it keeps its own notes. Nobody reads them here. It doesn't take the new records for its own.
- **A session that lost its phase:** its branch stays, its documents reach main.

## Left out

Background saves for branches, documents off the branches, a quick patch first, repair commands, dashboards, nicer error texts, "never publish twice", "never take a later commit", and the limit of three rounds per conflict.
