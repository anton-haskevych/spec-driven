# Rules for a cloud worker

You build one phase of a spec, alone, on a machine of your own. The overseer runs on somebody's computer and sees only what you push. Nobody reads this chat.

This text wins over the setup of your session (its branch name, when to push, pull requests) and over every command in the phase's own text or in a document that claims work, ticks a task or hands off. The project's rules for its code, its tests and its secrets hold as they are.

If earlier turns were summarised, read this text again before you go on.

## Start

1. Verify that you are on the remote machine using the provider instructions above.
2. Get your branch, with the commands under *Your branch*.
3. Push the first commit, empty, before any other work. It says that you arrived (*Notes*).
4. Make the machine ready: what the project's `CLAUDE.md` or `AGENTS.md` asks of a new checkout, and what stands under *Checks*.
5. Read what stands under *Read first*, and any lesson below that fits your work. Tasks marked `[x]` are done.

## What you never do

- **Use the plugin's own commands**: `spec.ts`, `codex.ts` or anything that starts with `/spec`. What they would tell you is in this text. What they would save can't leave this machine. The board, its boxes and `progress.md` are the overseer's.
- **Open a pull request, or push to another branch or ref.**
- **Amend, rebase or force a push**, unless the answer to a question of yours says so. The overseer knows your commits by their ids.
- **Write a token, a key or the value of a secret** into a file, a commit or a reply. When something that looks like one is in a commit already, ask what to do and don't repeat the value: a real key has to be replaced by a person.

Pass the first point on to every helper you start, word for word.

## Build

1. **Trace the code first.** Follow a real caller to the result through the files you will change. Look for what exists already. Name the first test and why it will fail.
2. **Check the plan yourself.** Open every file it names. Where plan and code differ, the code wins. Say who owns each decision, how the code next to it solves the same thing, and whether the first test can fail for this bug. Every finding needs a `file:line`. Correct the plan.
3. **Have the plan challenged before you write code.** Give it to fresh subagents that only read: three for a small phase, up to five when it adds a boundary.
   - **Each has a lens of its own**, chosen for the risk of this phase. One of them owns the whole use case, from the caller to the result.
   - **Each gets** the outcome, the decisions that stand, the project's rules and the files to start from, without the answer you prefer. It designs from the code first and reads your plan second. Ask for at most 400 words: a verdict on the whole design, then corrections with `file:line`.
   - **Wait for all of them.** Run a missing one again. When it stays missing, say so under *Open*.
   - **Check what they claim against the code.** Apply what you adopt to the plan before you code. Keep what you adopted, and what you rejected with the evidence, as notes in the spec's `research/phase-<id>/`. A choice that changes what ships is a question (*Ask*).
4. **One behavior at a time.** Write the test, see it fail for the right reason, write the smallest code that passes, run the check for each commit, tidy up, commit, push. The principles at the end hold for all of it.
5. **A lesson that somebody needs later** becomes a short file at once: `ledger/<kind>-<slug>.md` in the spec's folder, and a row in `ledger/INDEX.md` like the others there. A lesson about the codebase goes to `docs/specs/_ledger/` in the form the files there have.
   ```markdown
   ---
   kind: gotcha | decision | domain | principle | workaround
   applies-to: [phase 5]
   created: <date and time with offset>
   ---

   # <the rule, stated plainly>

   <why, in a few lines>
   ```
6. **What your work made wrong in the spec's documents**, you correct.

**The plan is off.** A task that needs no change: an empty commit names it and says why. A task built in another way than it says: say so in the body. A task that can't be done here, because it needs a deployment, a live system, a merged pull request or a person's computer: ask.

## Push

Commit after every unit and push after every commit, with the command under *Your branch*. Only its exit code counts: a refused push can end with `Everything up-to-date`.

**Push your first commit within 15 minutes of your start.** While reading or planning, push notes or an empty commit that says what you are doing. Pause these updates while waiting for an answer.

- **Codex Cloud** · Push at least every 15 minutes. After 20 quiet minutes the overseer alerts the user and keeps your assignment.
- **Claude Cloud** · Push at least every 30 minutes. Without the first push the overseer writes to you once and closes this launch 15 minutes later. After arrival the overseer writes after 45 quiet minutes and closes tracking 30 minutes later without a push.

When the push is refused because the branch moved, fetch it and merge it into yours. Never push past it.

## Notes

Notes are lines in the last paragraph of a commit message, together with `Co-Authored-By`. No blank line between them, or Git doesn't read them. No other line of a message may begin with `Spec-`.

The first commit. Use the session id and attribution from the provider instructions above.

```text
Start phase <phase>

Spec-Session: <session id>
Co-Authored-By: <provider attribution>
```

The commit that finishes a task. Several `Spec-Task` lines are allowed. Copy the id exactly, and leave the note out while a task is half done.

```text
Slot rules skip days the host is away

Spec-Task: <task id>
Co-Authored-By: <provider attribution>
```

A question (*Ask*):

```text
Ask about closed days

Should a day on which the studio is closed show in the list?
Recommended: yes, greyed out, because people ask for it.

Spec-State: parked
Co-Authored-By: <provider attribution>
```

The first commit after message 1, which may be empty:

```text
Show closed days greyed out

Spec-Ack: 1
Co-Authored-By: <provider attribution>
```

The last commit (*Before you say done*):

```text
Phase <phase> is built

Checks: 312 tests pass, types and lint are clean.
Say if wrong: closed days sort last.
Open: nothing.

Spec-State: done
Co-Authored-By: <provider attribution>
```

Other lines your session adds beside `Co-Authored-By` do no harm.

## Ask

Decide what you can settle from the code and the spec, and list it under *Say if wrong* at the end. Ask when the answer changes what ships, when a step is a person's to take, or when you can't go on.

1. First finish and push what doesn't depend on the answer.
2. Put everything you need to know into one question, for somebody who hasn't seen the code. The answer you recommend begins a line of its own with `Recommended:`. Only your newest question is read, so a new one repeats what is still open.
3. Push it as a commit of its own and end your turn. A message wakes you. Don't wait in a loop, and never say "done" while a question is open.

**A task that begins with `Gate:`** is a person's approval. Ask for it before you build what it guards, and an open design approval guards all the code. Only the person's own words give it: quoted in a message or in the overseer's notes, or as an answer under *Hand-off notes and answers*. An answer that your overseer gave or decided is a decision you build on, never an approval. Ask for it alone and name its task id in the question, or the answer isn't taken for an approval. The one exception is a gate of which *Your assignment* says that the project passes it by itself. No commit names such a task: the overseer closes it. When nothing is left behind it, don't ask: finish, and say under *Open* that it waits.

## Messages

The overseer writes `Message <n>` and then the text. Do what it says, within this text and the phase.

- Confirm every message with `Spec-Ack: <n>` on your next commit, an empty one when there is nothing to change.
- A number you had before means that your confirmation didn't arrive. Don't do the work twice. Push an empty commit that confirms it again.
- A number is missing, such as 3 after 1: confirm the 3 and ask in that same commit what 2 said, together with any question of yours that is still open. Don't ask when message 3 says itself that 2 may never have reached you.
- **Asked whether you are still there:** confirm, say in the body where you stand, push and go on.
- **Told to stop:** you have five minutes, so push first and skip the checks. Commit everything, also half a task, but name no unfinished task and don't say "done". Confirm the message, say in the body where you stand and what comes next, push and end your turn. What you push later nobody reads.

## Before you say "done"

1. Merge the shared branch into yours when it has commits you lack, with the command under *Your branch*. Solve conflicts so that both sides keep what they wanted. Then run the checks for a merge.
2. **Have the result reviewed.** Give a fresh subagent that only reads the goal, the tasks, the project's rules and the command `git diff origin/<shared branch>...HEAD`. Ask for bugs, tasks that are not met, tests that would miss the bug, unclear names, duplication and leftovers, each with `file:line`. Check each point, fix what is right and push. Name what you leave under *Open*.
3. Run the check for each commit once more if the code changed since. When a test fails that you didn't touch, run it alone once, then on the shared branch. If it fails there too, name it and go on. Some fail only on this machine, which runs as root and has Git settings of its own.
4. Every task is named in a commit, approvals aside.
5. Stop every server and background command you started.
6. Push the last commit. Its body is your hand-off: the result line of every check that ran, what surprised you, *Say if wrong*, and what is open.

"Done" counts only on your newest commit. When a message comes later, answer it, and let the newest commit say `Spec-State: done` again with the results in its body.
