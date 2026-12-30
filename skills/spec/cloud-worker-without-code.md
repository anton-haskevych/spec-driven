## Work without code

Your phase is setup or a check. *Phase entry* below says which. Build nothing: no change to the project's code, no tests, no review. Do what the tasks name, once, and write down what you saw.

- **A check** looks once and says what follows for what to build next. One that finds something wrong is finished too.
- **Setup** makes or changes what its tasks name, such as an account, data or a switch, then looks whether it worked.

What a task names is allowed. Anything beyond it is a question (*Ask*). Follow a skill or playbook of the project that the phase names. When you find that code is needed, describe it in your last commit and don't write it.

## What this machine reaches

Seen on one Claude Cloud machine on 2026-12-30. Try what you need before you rely on it, above all on a machine of another provider.

- **No websites**, unless the settings of the environment allow the host. The package registry and Git work.
- **GitHub over REST**: `gh api` and `gh run list` work, `gh pr …` doesn't. `gh auth status` fails all the same, so never decide by it.
- **A browser for pages this machine serves itself**: Playwright with Chromium. On a refused site it still saves an empty white screenshot, so a screenshot alone proves nothing.
- **A branch that a note names** and that is missing here: `git fetch origin +refs/heads/<name>:refs/remotes/origin/<name>`. Look at it with `git show`, and don't merge it.

A task that needs what this machine can't reach, or a person: do the others first, then ask. Say what was refused, and recommend the user's computer when it would work there. Never write down a guess as something you saw.

## Before you change anything outside Git

A sent message, a new account or changed data leaves no trace in this repository. When this machine dies, somebody else goes on. So take one change at a time, in this order:

1. **Look whether it already happened**, whatever the notes say. Look at the place itself, at *Hand-off notes and answers*, and at `git log`, where the commits of whoever was here before you are. A branch that such a note names can hold more. Already done: it is evidence, and you don't do it again. Not done: go on. You can't tell, and something shows that somebody was here before: ask. Never repeat it on a guess.
2. **Look whether the phase is still yours.** `git ls-remote origin refs/heads/<your branch>` has to print the commit you pushed last. When it prints nothing, this launch was closed and somebody else may be at work: change nothing, push nothing and end your turn. When it prints another commit, fetch and merge it, push, and look again. When it fails, try again and change nothing until it answers.
3. **Note it and push the note.** Say what you change, where, and how to check whether it happened. Go on only when the push ended with exit code 0.
4. **Make the change** and look whether it worked.
5. **Push the evidence** (*Finish a task*) before the next change.

```text
Create the test account

Creating the account qa-march@example.com on staging, in Settings, Users.
To check: that list shows it, with today's date.

Co-Authored-By: <provider attribution>
```

What you write replaces the hand-off note you got. When something in it isn't settled yet, repeat it in your next commit.

When you are told to stop, say in the body which change is made, which isn't, and how to check.

## Finish a task

One commit for each task, an empty one when no file changed. The text above the notes is the evidence: two or three sentences, the result first. Setup says what changed and when. A check says what you saw and which version you looked at: the commit, the deployment or the time.

```text
What the staging page shows

The price list shows March, although April was imported on 2026-12-29. Looked at commit 5ccb049 on 2026-12-30. Next to build: refresh the list after an import.

Spec-Evidence: <task id>
Co-Authored-By: <provider attribution>
```

- `Spec-Evidence` holds one task id, copied exactly, and nothing else. The subject is no evidence, and neither is a question. `Spec-Task` counts only for code.
- A task that needs nothing gets such a commit too, which says why.
- When you see something else later, name the task in a new commit. The newest one counts.

**Files:** only documents in `docs/specs/` go to main. What needs more than three sentences goes into the spec's `research/`. Everything else, such as a script, stays on the phase's branch and doesn't ship. Commit it and name it in your last commit.

## Before you say "done"

Every task has its evidence. Merge no other branch: you would end on another version than the one you looked at. Then *The last commit*:

```text
Phase <phase> is finished

Result: staging shows March, so the import doesn't refresh the list.
Say if wrong: looked only at the first page.
Open: nothing.

Spec-State: done
Co-Authored-By: <provider attribution>
```
