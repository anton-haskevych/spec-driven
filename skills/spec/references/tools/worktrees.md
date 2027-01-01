# Worktrees and ownership

## Trees

`bun ${CLAUDE_SKILL_DIR}/tools/spec.ts trees place <spec> <phase> [--json]` gives the session its worktree: one per spec PR group, on branch `feat/<spec>-pr-<group>` (`feat/<spec>` when the phase has no `pr:`). In spec-branch mode a lane's tree is cut from `origin/feat/<spec>`, a ship-alone group's from the default branch, and group `default` is the final PR on `feat/<spec>` itself. It finds the tree by branch, then by the workspace scan, and refuses one another session is working in: a live claim on it, a session mid-task there, or an idle one that left uncommitted changes. A session left open after its handoff, idle in a clean tree, doesn't hold it. An existing tree is fast-forwarded to its published branch when it is clean and nobody works or starts there, and says so when it stays behind. A branch whose PR is merged keeps its name and starts again from main when its phase is placed, with every later commit, and the next PR opens from it. Nobody has to name another branch. A crew's lanes and shared branches never do that: `crew continue` cuts the next one. Without a tree it reuses a local branch, takes over `origin/<branch>`, or cuts a new tree from a freshly fetched `origin/<default>`: never local HEAD, never the WorktreeCreate hook.

A new tree gets the gitignored files `.worktreeinclude` lists (`.env`, `.env.local` without one) and names the `gates.bootstrap` gate to work through. Trees go under one root per person and clone: `worktrees.root` in `<git-common-dir>/spec-driven/local.md`, never committed, detected on first use from where that person's trees already are (`~/claude-worktrees/<repo>` when there are none). When the user asks to keep trees elsewhere, rewrite that key.

`trees prune` lists trees under that root whose branch is merged (an ancestor of origin after holding work of its own, a commit made on it or a push under its own name, or a merged PR's head), fully pushed, and with no session open in it, idle ones included; a worktree another tool made elsewhere (an Orca chat's, a Codex task's) and a fresh branch that never held work are never listed; `--apply` removes them and their branches. A folder goes only when nothing in it would be lost: edits, untracked and ignored files keep it (`.env.local`, a database, notes, logs, a nested repository), except packages, caches and build output, and files that are the same in the main checkout. A program that runs in it keeps it too, and so does anything that can't be read; folders beside the trees that git doesn't list as worktrees are named, never removed.

`finish` starts `trees prune --auto --spec <name>` for its spec. A crew's tick and whoever opens a spec start it for every spec, at most once an hour, which also takes a session's own folder after it is gone. Both keep every group with unfinished work and leave occupied trees alone, also one that was just given to somebody. A folder that stays for what is in it is named once, under the pack of the next session a person opens or in the overseer's tick (`The finished folder … stays: …`), and `trees prune` lists all of them with the reason. Tell the user. Delete one only on their word for exactly that folder: look through it again, name what goes, then `git worktree remove --force <path>`. [Start a phase](../start-phase.md) places before it claims, and the board targets ready rows at their tree and shows `prune N merged trees`. A tool command, not a `/spec` sub-command.

### Answers of `trees place`

Its answer decides whether to claim at all.

- `Tree: <path> · … · existing`, where `<path>` is your working directory: stay.
- `… · brought up to date (+N commits)`: pass it on and refresh the pack, which is older than the files.
- `… · starts again from main after PR #<n>`, also `with the 2 later commits`: the PR of this branch is merged, and it is ready for the next work. Pass it on, refresh the pack and go on. It reaches origin with your commits.
- `Not up to date: PR #<n> is merged, and …`: the branch didn't start again yet, and the line says what to do. Do that yourself, and keep to its order: claim first, because a crew's claim compares the folder with its launch. Settle a clash so that both sides keep what they wanted, and ask only when two product decisions contradict each other. Unsaved edits that aren't yours stay whole: look whose they are as below. Place the phase again only where the line says so. When it repeats because main can't be read, stop there and say so.
- `Not up to date: …` about missing commits: newer commits are missing here and the line says why. Tell the user before claiming. For `it also has N commits of its own`, merge `origin/<branch>` here first. For unsaved edits, ask whose they are and never delete them. A crew worker settles edits of its own phase as its rules say, then merges `origin/<branch>`. When the line says someone works or starts there, leave the folder alone.
- `Not checked for newer commits: …`: pass it on in one line and carry on.
- Any other `Tree: <path> …`: switch with `EnterWorktree` and carry on there. Pass on a `Trees:` line (the tree root it just detected for this person) and a `Setup failed:` line.
- `EnterWorktree` refuses (a session already inside another worktree can only switch into `.claude/worktrees/`): run `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts launch execute <spec> <phase>`, which opens a session in that tree. Pass on its last line and stop.
- `trees: <path> is busy, <reason>`: another session works there, is mid-task or left uncommitted changes. Never share a tree and don't claim. Tell the user which session and why, and stop.
- Any other `trees:` refusal (no origin, no default branch): work where the session is, and say so in one line.

## Claims

`bun ${CLAUDE_SKILL_DIR}/tools/spec.ts claim take <spec> <phase> [--continue | --take-over] | claim release <spec> [<phase>] | claim list` says who works on a phase. The hub, which every clone on this computer shares, decides at once, also without an answer from GitHub. The claim goes to origin in the background, as the ref `refs/spec-claims/<spec>/<phase>`. When somebody on another computer takes the same phase in between, whoever is on origin first keeps it. The other session and its overseer hear so. [Start a phase](../start-phase.md) takes the claim, and `finish` releases it. Take refuses a phase that is not in the spec, one in progress in another worktree, or one held by a live session (`claim refused: …`). It takes over a claim whose session closed, whose worktree is gone, or whose phase is done. When session liveness can't be read, nothing is taken over. A phase somebody holds on another machine is refused too (`claimed by <user>@<host> …`). Release answers at once too: `goes back by itself` means that the ref goes once this session's changes and commits are on origin. Commits of the branch leave by themselves when a turn ends, never those of the default branch. A cloud start still has its claim, branch and plan on origin before it begins.

`--continue` is the user's "continue": it takes the claim of another computer whose holder showed no life for an hour (a tick, a note, a commit, the end of a turn), and refuses otherwise. `--take-over` is the escape hatch: it takes any claim, local or remote, live or not, and only runs on the user's word ("take it over"). Whoever loses a phase is told, can't tick it or push from its folder any more, and keeps everything in that folder. The packs skip phases another live session on this machine or anyone on another machine holds, and say who worked on them last, when and how far (`### Picked up from`). The board shows claims in flight, other machines' claims as `remote <age>`, and lists them under needs you after `REMOTE_CLAIM_STALE_DAYS`. A tool command, not a `/spec` sub-command.

### Answers of `claim take`

- `took over <spec> phase <id> from <holder> (closed)`: you hold a claim its session left behind. Say so in one line.
- `claim refused: … Try again in a moment`: another process here is at that phase. Run the take again once, and stop with that line when it says so again.
- `claim refused:` for a **bound choice**, including assent to a suggestion, stops the attempt. Report the holder, location, age and any explicit takeover offer. Never repick.
- Only an **unbound automatic pick** that lost a claim may retry with `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts context execute <spec>`. Stop if no different eligible phase is returned. For a replacement run Stage B with that pack, then place and claim it.
- **"Continue"** ("continue the tags spec", "go on where Taras stopped", `execute <spec> continue`) is the user's word that the phase changes hands: `claim take <spec> <phase> --continue`. When the holder showed life in the last hour it refuses. Then ask the user, and take it over only when they say so. In a session that was just told that somebody else took its phase, "continue" means the conversation: say who has the phase and ask.
- `claim: PR #<n> … is merged`: the line says where the work goes on. `Place the phase again`: run `trees place` here and follow its answer, also as a crew's worker. Your claim stays. `the crew goes on with its next branch`: commit nothing here. Hand off as a crew's worker, and the crew starts the phase again. `this work goes on at <branch>`: switch to that branch's folder, or make one for it, and claim there. Never ask the user for a branch.

## Unsaved work

When a turn ends, what is only in a claimed phase's folder leaves by itself: commits go to their remote branch, unless the PR is in review or merged, a release holds the branch or a commit has a key or a Git LFS file in it, and edits are copied to `refs/spec-saved/<spec>/<phase>/<folder>`. Keys, unsaved files that aren't plain text (pictures too), files over 20 MB and ignored files stay out and are named. The folder, its index and its branch are never touched. The packs show what others left and when. `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts edits restore <spec> <phase>` puts it into the folder of whoever has the phase, as edits, and into a folder of its own when anything is in the way. Run it again after an interruption and it goes on. `edits discard <spec> <phase>` is for work that nobody wants. Only the computer that made a copy deletes it, once each of its files is committed there, somebody discarded it or the phase is done. A folder that was deleted and made again is offered its old copy. A tool command, not a `/spec` sub-command.

### When work can't leave

- A merged PR: where the line names `trees place`, run it and your commits come along. Otherwise they stay here, safe on origin, until the work goes on where the line says.
- A PR in review waits for you: run `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts push` once, when the chunk is finished.
- Another commit on the remote branch: merge it here.
- A key in a commit: take it out of the commit, and never push past that line without the user's word.
- A Git LFS file in a commit: run `spec.ts push`, on a lane too, because only a push with hooks brings the file.
- A file that is `Not in the copy` exists only on this computer. Pass that line on to the user.
- `Edits that were copied before are now neither in this folder nor in a commit of it`: you know whether that was on purpose. Then `edits discard`, else `edits restore`.
- Without Bun, push after each commit: `git push -u origin "HEAD:refs/heads/$(git branch --show-current)"`. Never `--no-verify`.

### Restore what was left

It can be yours, from a folder that is gone. On yes run `edits restore` after the claim and read what it brought before you build on it. On no run `edits discard`, so nobody is asked again. Another person's copy and folder stay.
