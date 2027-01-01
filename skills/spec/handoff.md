# Handoff Mode

## Overview

Check the spec and run update here for any implementation work, without a second report. Save pending work in the phase note. Keep parked questions in their own records. Clear the note only at a clean boundary. Reconcile the documents, check and commit this session's work, then run finish. Report what was sent, any blockers and the actual close result.

If update only needs to close a phase, use reflection and commit here and return to update before finish. A crew worker hands back only its assignment and stops.

## 0. Preconditions

Apply the entry's [workflow capabilities](capabilities.md) throughout this mode.

Run SKILL.md → *Preconditions*. A legacy spec without `ledger/` follows `legacy-layout.md` → `create`, `prep`, `review`, `handoff` (offer to create the ledger before writing entries).

A handoff covers the note, its commit, the send and giving the phase back. Ask only for a real choice, such as conflicting edits or a changed destination.

## 1. Run the update flow

If there is implementation work that isn't recorded yet (new commits, unchecked items that are now done, uncommitted changes):

- Read [update.md](update.md) whole unless this chat has it, and follow it from *Load current state* (§2) through *Update frontmatter* (§7). Then come back here. Skip its report and *Close the phase* (§8 and §9), also when a tick completes the phase: the steps below reflect, commit and report once. Do in those sections: load state, cross-reference git, tick and change tasks through the commands ([Plan changes](references/plan-changes.md)), capture durable learnings into the ledger, update `code-map.md`.
- Leave `pr-opening.md` alone: phases done / left live in the phase state, status and the board. Do **not** tick the pre-PR checkboxes here; those are ticked only when the PR is about to open.

If there is none (e.g., it is recorded already, or you only added spec details, did research, or had a design conversation):

- Skip to section 2, but still check `git status` — if spec files were modified, note that.

## 2. Reflect and redirect

This is the critical step. Reflect beyond what the structured `update.md` flow already captured. Think about what YOU know right now that a fresh agent won't — and **route each piece of knowledge to the right artifact**.

### Reflection prompts

Walk through these explicitly:

- **Business decisions / pivots / approach changes** — what did we decide this session that future agents must know?
- **Hard-won gotchas** — what traps bit us that would bite the next agent?
- **Standing principles / rules of thumb** — did any cross-cutting rules emerge? ("always X before Y", "never use Z in this codebase")
- **Newly understood domain facts** — what did we learn about how the data model, entities, or features actually work, beyond what the existing spec documented?
- **Implicit assumptions** — what are we relying on that isn't written down anywhere?
- **Environment state** — branches, migrations pending, services running, feature flags, fixture data
- **Conversations or decisions made with the user** that didn't make it into `design.md` or `technical.md`
- **Half-built state** — handler wired but mapper not done; test exists but skipped; migration written but not applied
- **Blocked or open questions** — what needs user input before the next agent can proceed?

### Redirect each reflection item

For each item that came out of the reflection, write it to the right place. **Nothing goes into `progress.md`.**

#### Durable learnings → new ledger entries

If the item is cross-phase, a standing rule, a domain fact, or a decision that future sessions need to know:

- Write `docs/specs/<name>/ledger/<kind>-<slug>.md` per [Ledger entry format](references/ledger.md#ledger-entry-format) and [Write discipline](references/ledger.md#write-discipline): narrowest correct `applies-to`, `load-bearing` only for must-always-surface knowledge, update a near-duplicate in place, add the INDEX row. In the body, capture the reasoning, not just the conclusion.

#### Ephemeral pending state → the phase's hand-off note

If the item is half-built code, session-specific "pick up from here" instructions, open questions, or environment state that only matters until the pending work is resumed:

- Follow [in-flight semantics](references/writing.md#in-flight-semantics). Write the note to a scratch file in the shape below, then run `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts phase note <spec> <phase> --file <that file>`. It writes the note where the next session's pack reads it: `in-flight/phase-<id>.md` for a spec in files (overwriting the file but keeping its `## Needs you`), the phase's record document for a spec on the board. Pass its `note:` line on. A question for the user is never part of the note: `phase park` asks it (one open question per phase) and `phase unpark` records the answer, and the board reads them from where `phase park` put them. One note per phase is what keeps two sessions on one spec from colliding. The note holds only the current pending state. A change outside Git whose task is still open is part of it, with how to check whether it happened.
- A session with no phase (the PR gate) writes `in-flight/pr-<group>.md` by hand, and commits it.
- A legacy `docs/specs/<name>/in-flight.md` from before the split: move the part about this phase into its note and leave the rest; delete the legacy file once nothing pending is left in it.

- Use this shape:

  ```markdown
  # In-flight state

  **Session ended:** <YYYY-MM-DD>
  **Active phase:** <N> — <Name>

  ## Where things stand

  - [what's working right now — "X is deployed and tested", "Y renders correctly"]
  - [what's half-built — "handler wired but mapper not done", "test exists but skipped"]
  - [what's blocked — "needs user input on Z", "waiting for API access"]

  ## Implicit context

  - [environment state — branches, migrations pending, services running, feature flags]
  - [conversations or decisions made with the user that didn't make it into design.md]

  ## Pick up from here

  - [the single most actionable first step for the resuming agent]
  - [any setup needed — "run migrations", "check out branch X", "read file Y first"]
  ```

Omit subsections that have nothing to report. Err on the side of writing too much — the next agent can skim, but can't recover what you didn't write.

#### Clean boundary? Clear this phase's note

The session ends at a **clean boundary** when every task of the phase is done, no spec change waits for a commit, and nothing is open: no blocker from this session and no unanswered question (the pack's `Parked:` line). Then nothing is pending, so clear the note with `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts phase note <spec> <phase> --clear` (for `in-flight/pr-<group>.md`, `git rm` it). Only a note that must outlive the phase stays, such as a deploy still to do.

What the answer means on the board:

- `saved here, not sent yet`: it is on this computer and goes by itself. Carry on, and don't repeat it. Never report it as delivered.
- `has no hand-off note`: nothing to clear. When it adds that an earlier edit is not sent yet, that one is on its way.
- **No answer, or you are not sure that it ran**: a new command starts from the note that is there now, which can be somebody else's. First run `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts record status` and read the phase's note and questions again (`context status <spec>`). Repeat the command only when the note is still the one you meant.
- `the newer note stays`: somebody changed the note after you read it. Read theirs. Then decide what is still open, and write one note that says both, or leave theirs. Never clear it just because your first try was a clear.
- `Kept on this computer and not on the board`: an earlier edit lost to a newer note. `record status` prints all of it. What still counts goes into your note. The kept text is private to this computer until then.

#### Reconcile the docs

Before the commit, fix the facts this session changed, so the next session reads docs that agree with what this one learned. Walk what this session did (the ledger entries you wrote above, each `spec.ts phase` command you ran, each decision with the user), not the whole spec:

- **A decision made or changed** → its row in `design.md`'s decisions table: add it, or change the row it replaces.
- **A contract that changed** (a command's output, a file format, a function the spec names) → `technical.md`.
- **A phase whose plan no longer matches the code** → its prose (goal, guidance, files to touch), edited by hand; its deliverables and edges through `spec.ts phase task` and `spec.ts phase set` ([Plan changes](references/plan-changes.md)).
- **A ledger entry the work contradicted** → set its `superseded-by:` to the new entry and end its INDEX row with `[superseded → <new>]`, as [*Write discipline*](references/ledger.md#write-discipline) says. An entry in another spec: edit it the same way, run `spec.ts doctor <that-spec>`, commit its ledger with yours, and pass its paths to `finish` with `--also`.

Edit only the line or row that says the opposite; nothing contradicts → move on. Drift this session didn't touch is review's job. review.md §6 is the model for editing spec files directly.

### Explicit prohibitions

Handoff **must not**:

- **Append anything to `progress.md`.** No handoff blocks, no session logs, no "Implementation Notes" entries.
- **Tick, edit or add a plan line by hand.** Ticks and plan changes found while reflecting go through `spec.ts phase …` ([Plan changes](references/plan-changes.md)); §1's update flow runs them.
- **Prepare the next phase.** Don't read its context or decide which ledger entries matter for it. `resume.md` does that at pickup, with the ledger filtered by the phase.

## 3. Commit

Run [the spec check](references/tools/checks.md#doctor) with `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts doctor <spec-name>`. Fix every `error` line and any `warning` this session caused, like a ledger entry with no INDEX row. Leave older warnings alone and name them in the completion signal.

Commit all changes, spec files and code, naming the files you mean. Leave `docs/journals/` out: journals stay on this computer. When the person asks to publish one, commit it on a branch, and it goes to main with the PR.

```
[handoff] <spec-name>: <1-line summary of session work>

Durable learnings captured in ledger: <comma-separated entry slugs>
In-flight state: <"pending" | "clean boundary">
Next: <what the next agent should pick up>
```

**A lane of a spec branch** (the crew brief's `Spec branch:` line, or `push` refusing `… is a lane of <spec>`) first takes in what the others did: `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts merge-back <spec-name>`. Run each `Gate:` it prints and commit any fixes. A conflict → resolve it here, commit, run it again. If a required gate fails, keep the phase and say so.

## 3b. Finish

On Claude and Codex, report local safety, remote delivery and checkout freshness separately. A recoverable named save lets you leave when `finish` says so. Its claim and cleanup can still be waiting for publication. Never report them as completed early or start a second worker to check a pending start.

For how the session closes and when the claim returns, see [Finish](references/tools/publication.md#finish).

`bun ${CLAUDE_SKILL_DIR}/tools/spec.ts finish <spec-name>` (repeat `--also <path>` for each companion this session committed, including both paths of a card move and any project lesson) does the rest, in this order: the spec's status, the send, the leftovers of a frozen `progress.md`, then giving the phase back, ending the session and removing finished folders. It checks before each of them, and gives the phase back only when nothing is left that needs this session. What is saved here leaves by itself afterwards, so never wait for it or check on it: `goes back by itself` and `being sent` are final answers. Never run those steps yourself.

It prints what it did, an `Open:` line for each thing that is still open, and the close sentence as its last line.

- **An `Open:` line that is yours** (a commit, the note, a doctor error, `merge-back` and its gates) → do all of them, then run `finish` again. It can run any number of times.
- **A commit holds what looks like a key** → take it out of the commit, and tell the person when it was a real one. Only on their own word that it may leave: `spec.ts push --cleared <commit>`. A crew worker parks the phase instead.
- **A commit has a file `which is kept by Git LFS`** → run `spec.ts push`, on a lane too. It runs the project's hooks, and they bring the file.
- **The send was refused** → its line says why. Go on as [*Send to origin*](references/send.md) says, `resolve-docs` included, then run `finish` again.
- **Origin didn't answer a send that it had to do itself** (documents for main) → run it again in a moment. If that doesn't help, stop there: the phase stays yours, and the sentence says so.
- **`One thing for you: …`** is a decision for the person. The work is safe and the phase is free.
- **`… no longer has phase <id> …`**: another session has the phase now. Print the line as it is, because the user needs to know who goes on with that work.
- `writer protection:` → stop, as SKILL.md → *Writer protection* says.

Without Bun, keep the commit here and report publication and claim release as pending. Never push a shared checkout by hand.

## 4. Signal completion

Open with SKILL.md → *Reports* once. Use the [status summary](status.md#5-render) for **Left:**, with code first. For example, `Left: code 3, design 1, set up 1 · awaiting release 2`. When the build is live, say so and name any setup, check or ask still open. Preserve the phase IDs and titles in Finish’s closing sentence so the next session can pick up a follow-up by name. Keep upcoming PRs separate from code to build.

Then print the handoff block.

```
---
Handoff complete for <spec-name>.

Committed: <commit hash> — <commit message first line>
Ledger entries added: <count> — <comma-separated slugs>
In-flight state: <"has pending work" | "clean boundary">
<the Remote: or Merged back: line, any refusal, and the claim: lines from Finish>

Unblocked: <specs whose needs point at phases finished this session, from `spec.ts graph <spec-name>`; omit the line if none>
---
<the Also here: lines from Finish, if any>
<the close sentence, the last line of Finish>
```

Then, in this order:

- **Crew worker** follows the [verified assignment](execute.md#crew-worker) and ends here. Stop every server, watcher and background shell started for the assignment. Say in your own words what is done, which checks failed, what is undecided or left, and your *Say if wrong* choices. `finish` prints no close sentence for a crew worker. Skip the PR question and Next sessions.
- **A PR decision was made** → carry out only the selected [action](references/pr-gate.md#actions) if still pending. Launch at most once, after `finish`. Draft ends without a babysitter. Skip Next sessions.
- **A PR group is ready and nobody asked** → follow the [PR gate](references/pr-gate.md) from the standing mode decision when its code phases and checks are ticked and there is no ready PR. Check `pr status <spec-name> <group>`. Verdict `none` can mean a PR without CI. If unclear, verify existence and draft state with `gh pr view <branch> --json state,isDraft`. Never open a second PR for the same work. Work finished after the merge gets the next PR from the restarted branch. Use the PR question instead of Next sessions.
- **Otherwise** print SKILL.md → *Next sessions*, with this spec's next ready phase at 1 when it has one.

Do not ask other follow-up questions or suggest work outside that block. Interpret a reply against the last question shown. Only a Next sessions menu uses SKILL.md → *Next sessions* step 3.
