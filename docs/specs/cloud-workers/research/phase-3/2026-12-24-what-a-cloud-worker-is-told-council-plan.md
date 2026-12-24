# Phase 3: persona council on the plan (2026-12-24)

Scope: the one text a worker on another machine ever gets, and the rules it reports by. The risk is a worker that follows the text to the letter
and is still misread, stuck or without a method. Council: Kent Beck (whole use case, clean code and architecture, tests), a SpaceX flight-software
engineer (every state from start to stop; maintainability), a professional who writes instructions for agents (conflicts, layers, smells).
Inputs: the recon and preflight notes beside this file. Opinions only.

## Verdicts

| Question | Beck | SpaceX | Instructions |
|---|---|---|---|
| A brief of its own, `renderBrief` untouched | keep | keep | keep |
| Rules as a section of `execute.md` | own file | one copy, in `execute.md` | own file |
| "Replaces §1, §3, §6 …" | say how to work instead | the sections that still hold never arrive | a full procedure instead |
| First test | passes with a wrong brief | the same | add: nothing in it points at what isn't there |

## Adopted

| What changes in the plan and where | Why (reviewer and evidence) |
|---|---|
| The rules live in `skills/spec/cloud-worker.md` and go into the brief whole. `execute.md` → *Cloud worker* is short: whom it is for, what no longer holds, and the pointer | Beck, Instructions. Every worker here loads `execute.md`, and *Crew worker* there also says that it wins. Task 3.3 still holds |
| The rules are a procedure of their own: trace, challenge the plan with fresh subagents, failing test, code, check, commit, push. `principles.md` goes along whole | All three: the CRM checkout has neither skills nor principles, so "§2 to §7" would point at nothing |
| The brief names both branches a worker may have to merge, with the commands written out | All three. "Moved" needs the phase branch, "done" the shared one |
| Refused with a reason: a plan that is still in files, tasks or text that can't be read, a phase with nothing left to build | Beck, SpaceX: `phase-block.ts:22` would tell the worker to stop and get what it can't get |
| The rules win over commands in the phase's own text | Beck, SpaceX: `phases/template.ts:20` puts "`phase tick` … closes one" into every phase on the board |
| A repeated message is confirmed again, not ignored. After a gap in the numbers the worker parks again and names what is missing. A commit after "done" says "done" again with the results | SpaceX, checked with `readReport`: an ack for message 2 ends a park whose answer 1 was lost, and any commit after "done" makes it "working" |
| An open design approval parks before code. Only a message that quotes the person counts as an approval, and no commit ever names the task | SpaceX, Instructions |
| A stop has a form: commit everything, confirm the message, say in the body where it stands, no `Spec-Task` for half a task, no "done" | SpaceX. The body becomes the hand-off note |
| The body of "done" holds the hand-off: results, *Say if wrong*, what is open | Instructions |
| After a summary the worker reads this text again from its transcript | Instructions: `execute.md` §8 ends the session there, and here nobody takes over. The path was checked on this machine |
| A small template for a lesson | Instructions: the format is in `SKILL.md` |
| The examples in the rules go through real Git, `readCloudBranch` and `readReport`, one state after the other, in `record-tick.git.test.ts` | Beck, SpaceX: hand-built notes stay green with a blank line that makes Git drop them |

## Not adopted, and why

- **`crew.self-approve` does not hold in the cloud** (Beck, Instructions). It is a person's standing word in the repo, and parking on it would stop a
  phase overnight for nothing. Where the settings name the phase's gate the brief says so, and the worker goes on without asking. It
  still can't close the task, so delivery finds it open. What delivery does then belongs to phases 4a and 5.
- **Save the text to a file first** (Instructions). The worker would have to write 30 KB again. The transcript has it.
- **Carry the spec's `CLAUDE.md`, code map and playbooks in the brief** (Instructions). They are in the checkout. The brief lists the paths.
- **A mistyped task id stays a problem for ever, and each new tip could be turned back for it** (SpaceX, checked). True, and it belongs to phase
  4a, which decides what is said twice. It goes to the ledger.
