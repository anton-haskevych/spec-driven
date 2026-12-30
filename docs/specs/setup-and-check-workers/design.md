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
| What it starts from | The spec's shared branch when there is one, else main. Main for what waits for a merge or deployment | Always main | A check can need code that isn't on main yet, and an after-release check looks at what is there |
| Where the places are kept | A field of the spec's layout, beside the PR groups | A second lookup of its own | Every reader of branches asks the layout already |
| Design and ask phases | Stay where they work today | A branch of their own as well | The next code phase often builds on a draft, which would be stranded there |
| Closing a task | Written evidence | A commit | A queued commit tick could close a task that has since become a check |
| Cloud evidence | A note of its own, `Spec-Evidence`, with one task id. The commit's text says what was seen | `Spec-Task` with a flag. The text inside the note | `Spec-Task` stays code only. A wrapped note is lost with all others of its commit (tried) |
| Kind at launch | Saved in the worker's `launch` facts | A new field on the queued tick | An older version would drop such a tick |
| After a break | The worker notes each outside change first, in the hand-off note. The next one looks first | A register of outside actions | The next worker already gets that note in full |
| Progress of setup and checks | A task finished since the launch, by the board's time | Any commit. Any finished task. A list of finished tasks saved at launch | A saved note would reset the limit of two tries, and a task finished earlier would add a third |
| Needed code that isn't in the folder | The brief names it and its branch | Refusing the start. Choosing another base | Most of this work looks at something outside the folder, and a refusal would stop it |
| What to call these phases | By their kind: "setup phase", "check phase". Together: "work without code" | "Task phase". A new name | The kind is the word in the plan |
| The cloud in the first release | Closed for setup and checks | Open from the start | Nothing brings their evidence home before the second release |
| Restart of what was named | By itself, up to two tries | Naming it again | Nobody would notice that it stopped |
| Who words a refusal | One function beside the table | Each caller | Two copies of the sentence exist already |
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
  │ worker died before this? one more starts, only to finish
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

This is how it is after the second release. In the first one the cloud column said no for check and setup, also when named.

`cloud: false` always stays here. A `Gate:` task still waits for the person, and `crew.self-approve` stays the project's choice. A phase that waits for a merge or a deployment starts only when named, and goes on by itself after a break.

## Messages

Draft wording. Names are examples.

**No kind**
```
tags 9 held · its kind is missing, so nobody knows who can do it. Next: read the phase, then crew direct --spec tags phase set tags 9 --work <setup|check|ask>. Use ask if a person has to do it.
```

`--spec tags` stands there only for a crew of that spec. For the board's crew it finds no crew and the command is refused. `commands/crew/tick-result.ts` builds the prefix already.

**Ask or design**
```
tags 8 held · it is an ask, which a person answers. Next: put it to the user in Needs you.
tags 7 held · it is design work, which needs a conversation. Next: tell the user it is ready.
```

**The overseer opens a tab**
```
launch: nothing opened. tags 9 belongs to your crew. Next: crew launch execute tags 9
launch: nothing opened. tags 9 belongs to your crew, and this crew is paused. When the user wants it to go on: crew resume --spec tags
```

**Finished**
```
tags 9 finished · staging shows March, although April was imported on 2026-12-29
tags 9 finished · test account created 2026-12-29 · 8 files stay on work/tags/9 and don't ship: scripts/seed.ts, … Next: add a code phase if they should be kept.
```
A check that finds something wrong is finished too. The line says what it saw, so the overseer can act on it.

**After-release check**
```
Release check: tags 12 can be verified now. Next: crew launch execute tags 12
```

The guides say the opposite today, "no worker runs it" (`references/crew/one-spec.md`, `one-spec-release.md`). They change in the same task. What needs a person's eyes is an ask.

**Setup stopped**
```
No progress: tags execute 9 · 2 tries ended without a finished task. Not trying again. Its note says: "<note>". Next: crew launch execute tags 9 --note "<what to change>"
```

## Edge cases

- **Two of them at once, or one beside code:** they run in parallel unless they share files.
- **The worker dies after an outside change and before the tick:** the note names the change and how to check it. Done: tick. Not done: do it. Unclear: ask.
- **No note after a break:** look before acting all the same.
- **The next one asks:** that isn't one of the two tries, so the answer finds the phase going on.
- **A cloud worker that was closed wakes up:** its branch on origin is gone, so it changes nothing and ends.
- **A setup phase in the cloud ends unfinished:** it goes on here, unless somebody names the cloud again.
- **The phase changes kind while a worker runs:** a cloud worker's evidence no longer counts, and the overseer hears why.
- **Uncommitted leftovers at the end:** they are committed to the own branch, never to another.
- **A phase begun earlier in the spec's own folder:** it goes on in its own. The hand-off note says what stayed behind.
- **The worker dies after the last tick:** the documents aren't on main yet, so it doesn't count as finished for the phases that wait. One more worker starts and only finishes.
- **The final PR has a babysitter:** setup and checks of the spec run all the same.
- **Another PR merges meanwhile:** nothing changes for the own branch.

## Left out

Deleting finished `work/` branches, blocking file types in documents, stopping older sessions, a hard stop for cloud setup whose approval comes later in the list, a new name for these phases, crews that run design phases.
