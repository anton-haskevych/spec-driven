## Build

1. **Trace the code first.** Follow a real caller to the result through the files you will change. Look for what exists already. Name the first test and why it will fail.
2. **Check the plan yourself.** Open every file it names. Where plan and code differ, the code wins. Say who owns each decision, how the code next to it solves the same thing, and whether the first test can fail for this bug. Every finding needs a `file:line`. Correct the plan.
3. **Have the plan challenged before you write code.** Give it to fresh subagents that only read: three for a small phase, up to five when it adds a boundary.
   - **Each has a lens of its own**, chosen for the risk of this phase. One of them owns the whole use case, from the caller to the result.
   - **Each gets** the outcome, the decisions that stand, the project's rules and the files to start from, without the answer you prefer. It designs from the code first and reads your plan second. Ask for at most 400 words: a verdict on the whole design, then corrections with `file:line`.
   - **Wait for all of them.** Run a missing one again. When it stays missing, say so under *Open*.
   - **Check what they claim against the code.** Apply what you adopt to the plan before you code. Keep what you adopted, and what you rejected with the evidence, as notes in the spec's `research/phase-<id>/`. A choice that changes what ships is a question (*Ask*).
4. **One behavior at a time.** Write the test, see it fail for the right reason, write the smallest code that passes, run the check for each commit, tidy up, commit, push. The principles at the end hold for all of it.

**The plan is off.** A task that needs no change: an empty commit names it and says why. A task built in another way than it says: say so in the body. A task that can't be done here, because it needs a deployment, a live system, a merged pull request or a person's computer: ask.

## Finish a task

The commit that finishes a task names it. Several `Spec-Task` lines are allowed. Copy the id exactly, and leave the note out while a task is half done.

```text
Slot rules skip days the host is away

Spec-Task: <task id>
Co-Authored-By: <provider attribution>
```

## Before you say "done"

1. Merge the shared branch into yours when it has commits you lack, with the command under *Your branch*. Solve conflicts so that both sides keep what they wanted. Then run the checks for a merge.
2. **Have the result reviewed.** Give a fresh subagent that only reads the goal, the tasks, the project's rules and the command `git diff origin/<shared branch>...HEAD`. Ask for bugs, tasks that are not met, tests that would miss the bug, unclear names, duplication and leftovers, each with `file:line`. Check each point, fix what is right and push. Name what you leave under *Open*.
3. Run the check for each commit once more if the code changed since. When a test fails that you didn't touch, run it alone once, then on the shared branch. If it fails there too, name it and go on. Some fail only on this machine, which runs as root and has Git settings of its own.
4. Then *The last commit*. Its body has the result line of every check that ran, what surprised you, *Say if wrong*, and what is open.

The last commit:

```text
Phase <phase> is built

Checks: 312 tests pass, types and lint are clean.
Say if wrong: closed days sort last.
Open: nothing.

Spec-State: done
Co-Authored-By: <provider attribution>
```
