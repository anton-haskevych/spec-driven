# Setup and Check Workers — Design

## Problem

A crew refuses every phase with `code: false`: "it is a task phase, which no worker runs". The rule is from October, when all such phases were a person's work. Setup and checks became agent work with `work-kinds`, and the rule stayed.

An overseer that was refused used `spec.ts launch`, which only opens a terminal tab. The crew could not follow, message, stop or recover that session. Without a branch of its own it committed 8 script files to the spec's shared branch, where the release check says "nobody recorded who brought it in".

One mark answered three questions: does it ship, can an agent do it, does it have a branch. Only the first answer was right.

## For whom

Overseers and their workers, in Claude Code and Codex. Anton sees less: no tabs, and one line when such a phase starts and when it ends.

## Decisions

| Decision | We chose | Rejected | Why |
|---|---|---|---|
| Who runs a phase | Its work kind, in one table: code, setup, check | The `code` flag. Only removing the refusals | The kind already knows. Tested: without a branch the start still fails |
| Where it works | A branch and folder of its own, `work/<spec>/<phase>` | The PR group's branch. `feat/<spec>-pr-<phase>` | As a PR group an open setup phase blocks the PR (tested). `-pr-` names misread ids like `9.10` and can collide with a group |
| What leaves the branch | Spec documents. Other files stay and are reported | Merging it back | Merged scripts stop the release check (tested) |
| What it starts from | The spec's shared branch when there is one, else main | Always main | A check can need code that isn't on main yet |
| Closing a task | Written evidence | A commit | A queued commit tick could close a task that has since become a check |
| Cloud evidence | A note of its own, `Spec-Evidence` | `Spec-Task` with a flag | Text may hold commas, and `Spec-Task` stays code only |
| Kind at launch | Saved in the worker's `launch` facts | A new field on the queued tick | An older version would drop such a tick |
| After a break | The worker notes each outside change first, in the hand-off note. The next one looks first | A register of outside actions | The next worker already gets that note in full |
| Progress of setup and checks | A finished task | Any commit | A saved note would reset the limit of two tries |
| Setup in the cloud | Only when named | Never. Always | It often needs accounts on the Mac. Anton wants the cloud wherever nothing prevents it |
| After-release checks | Only when named | By themselves | Somebody decides that the release is what should be looked at |
| Old phases without a kind | Refused, with the command that sets it | Guessing. Relabelling all | Some need a person |
| Overseer and tabs | `launch execute` names `crew launch` | Removing `launch` | Sessions without a crew use it every day |
| Older plugin versions | They go on and refuse these phases | Stopping them (`min_writer`) | That stops every session on the computer. The worst they do here is wait |

## Flow

```
ready setup or check phase
  │  the crew picks it, or the overseer names it
  ▼
branch work/<spec>/<phase> + folder, from the shared branch or main
  ▼
worker: read the hand-off note ─► was a change under way? look what happened
  │                               before each outside change: note it
  ▼
evidence per task ─► board
  ▼
documents ─► main      other files ─► stay on the branch, reported
  ▼
phases that waited can start
```

In the cloud the evidence comes in the worker's commits, and the crew's tick writes it on the board.

## Who runs what

| Kind | Here | Cloud | Ships |
|---|---|---|---|
| code | by itself | by itself when the crew uses the cloud | yes |
| check | by itself | by itself when the crew uses the cloud | no |
| setup | by itself | only when named | no |
| design | no crew worker | no | no |
| ask | a person | no | no |
| `code: false` without a kind | refused | refused | no |

`cloud: false` always stays here. A `Gate:` task still waits for the person, and `crew.self-approve` stays the project's choice. A phase that waits for a merge or a deployment starts only when named.

## Messages

Draft wording. Names are examples.

**No kind**
```
tags 9 held · its kind is missing, so nobody knows who can do it. Next: read the phase, then crew direct --spec tags phase set tags 9 --work setup (or check). Use ask if a person has to do it.
```

**Ask or design**
```
tags 8 held · it is an ask, which a person answers. Next: put it to the user in Needs you.
tags 7 held · it is design work, which needs a conversation. Next: tell the user it is ready.
```

**The overseer opens a tab**
```
launch: your crew runs tags 9. Next: crew launch execute tags 9
```

**Files stay behind**
```
tags 9 finished · 8 files stay on work/tags/9 and don't ship. Next: add a code phase if they should be kept.
```

**After-release check**
```
Release check: tags 12 can be verified now. Next: crew launch execute tags 12, or record what <name> saw.
```

**Setup stopped**
```
No progress: tags 9 · 2 tries ended without a finished task. Not trying again. Its note says: <note>. Next: crew launch execute tags 9 --note "<what to change>"
```

## Edge cases

- **Two of them at once, or one beside code:** they run in parallel unless they share files.
- **The worker dies after an outside change and before the tick:** the note names the change and how to check it. Done: tick. Not done: do it. Unclear: ask.
- **No note after a break:** look before acting all the same.
- **The phase changes kind while a worker runs:** a cloud worker's evidence no longer counts, and the overseer hears why.
- **Uncommitted leftovers at the end:** they are committed to the own branch, never to another.
- **A phase begun earlier in the spec's own folder:** it goes on where its hand-off is.
- **Another PR merges meanwhile:** nothing changes for the own branch.

## Left out

Deleting finished `work/` branches, blocking file types in documents, stopping older sessions, a hard stop for cloud setup whose approval comes later in the list, a new name for these phases, crews that run design phases.
