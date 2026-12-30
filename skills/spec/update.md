# Update Mode

## Overview

Compare the current plan and ownership with the work, commits and evidence. Record only verified progress through the plan's writers. Preserve parked questions, approvals and uncertain writes. Use revision for agreed changes to an existing plan.

Put durable lessons in the ledger, phase details in the phase and important paths in the code map. Keep pending work for handoff. Report a standalone update once. Closing a phase keeps the session and claim.

## Scope

Apply the entry's [workflow capabilities](capabilities.md). When changing structure, check the [layout rules](references/layout.md).

## 1. Preconditions

Run SKILL.md → *Preconditions*. A legacy spec follows `legacy-layout.md` → `update` instead of the sections below that target files the spec doesn't have.

## 2. Load current state

Read the readiness field alongside the proposed changes. Explain which choice would change and the first remaining obstacle. Keep the exact preview for apply. Capacity can change and launch checks it again.

For a requested reorganization, follow [Revise existing work together](references/plan-changes.md#revise-existing-work-together) before individual progress edits. Use the existing source for each plan. A mixed transfer keeps its original file and board homes. Skip automatic joining for that revision. Continue ordinary progress updates separately.

Read in parallel:

- The phase state: `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts context status <name>`, and for the current phase `context execute <name> <phase>` (its tasks with their ids). They read the spec wherever it lives ([Plan changes](references/plan-changes.md)). Without Bun, `progress.md`.
- `CLAUDE.md` — frontmatter (status, area, domain, scope)
- `technical.md` — skim for planned approach (needed for divergence detection)
- `code-map.md`
- `ledger/INDEX.md`
- The current phase's entry for its prose — the flat file or the folder's `plan.md`

The "current phase" is the active phase from SKILL.md → *Next-chunk rule*. If several phases are in progress, take the one this tree's claim names (`bun ${CLAUDE_SKILL_DIR}/tools/spec.ts claim list`) and list it under `Say if wrong:`; with no claim here, the one the conversation worked on.

## 3. Cross-reference with git

Run: `git log --oneline -20` and `git diff --stat HEAD~5`

Also check: `git status` — are there uncommitted changes?

Compare recent commits against unchecked sub-items in the current phase entry. For each item, classify:

- **Done as specified** — implementation matches what the phase entry described
- **Done differently** — implemented, but approach diverged from the phase plan (note *why*)
- **Partially done** — touched but not fully complete
- **New work not in spec** — discovered dependencies, prerequisite refactors, etc.

## 4. Apply progress changes

Every change below is one `spec.ts phase …` command ([Plan changes](references/plan-changes.md), [Spec-file writers](references/tools/plans.md#spec-file-writers)). Run `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts join <spec>` before the first one and pass on its line when it joins the spec. Report each command's own line. When more than progress changed, [take the reasons along](references/plan-changes.md#take-the-reasons-along).

An explicit update or a worker recording its own completed task covers the supported tick. Verify the current owner, version, task and evidence and read back the result. Preserve actual gate decisions. In files, prefer exact task text when recording multiple completions in one turn because the open-item numbers change.

When a managed tick reports a pending receipt, keep the claim and use the offered recovery check. An exact published match needs no reply and sends nothing. Leave any uncertain result pending. A retry that would send again needs its own decision. Follow the current entry’s capabilities throughout.

### Check off sub-checkboxes inside the phase entry

- Tick each completed sub-item with `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts phase tick <spec> <phase> <task>`, naming the task as the pack shows it (its id on the board, its text or `#N` in files). Without Bun, change `- [ ]` to `- [x]` in the phase's flat file or folder `plan.md`.
- **Work without code?** Follow [approval handling](references/start-phase.md#while-you-work) for `Gate:` items. Give each ordinary tick evidence. For example, `phase tick … --evidence "2026-09-24, Drive/Recordings/ballroom.mp4"` writes `- [x] Record the interview — 2026-09-24, Drive/Recordings/ballroom.mp4`. A link to the published page works too. No evidence from the user or the session, no tick.
- **A deliverable that changed** (reworded, no longer needed, newly found inside this phase): `phase task <spec> <phase> --edit <task> "<text>"`, `--drop <task>` or `--add "<text>"`. A done task stays as it is.
- **Do NOT check off or modify anything in `progress.md`** except in the narrow case below.

### Update the top-level phase checkbox in progress.md

- `phase tick` flips the top-level box itself when it ticks the last open sub-item. Without Bun: flip it to `[x]` only when **all** sub-checkboxes in that phase's entry are checked.
- Do not partially mark a phase as done at the top level.
- **On the board, live marks itself.** The installed plugin checks finished, pushed code in open specs on writable refresh. Every contributing merge needs successful workflows. A later success of the same workflow on the default branch can clear a failure if it contains the merge. A confirmed empty run list qualifies ten minutes after the verified merge. Pending, failed or unavailable evidence leaves the phase merged. Report the reason and let refresh retry. Source checkouts never infer a release.
- **Manual releases.** Read both `deploy.paths` and `deploy.gate` from the published settings. A matching path without a gate waits for a person. With a gate, [babysit](babysit.md) records evidence for that PR alone. Neither workflow success nor elapsed time replaces either requirement. When the user confirms the entire current phase is deployed, run `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts phase deployed <spec> <phase> [--date YYYY-MM-DD]` for the ticked phase. The recorded day releases [deployment waits](references/phases.md#phase-edges). New work after deployment goes in a new phase (`phase add <spec> "<title>" --work <kind> --after <phase>`).
- **File plans** keep their explicit markers. Without Bun, after confirmation insert ` · deployed <YYYY-MM-DD>` immediately after the pointer’s closing backtick, before any trailing note.

### New work → add or split a phase

Keep one kind per phase. Sort legacy no-code work when touched. For adds, splits, kind changes and redirects, recheck [which phase waits](references/phases.md#which-phase-waits). On code or design, repeat `--why "ref=reason"` for each setup, check or ask input. Put release-only waits on setup. Phase ids never change or disappear: `spec#7` refs, `[phase 7]` ledger scopes and `research/phase-7/` all depend on them.

- **Work that deserves its own phase:** `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts phase add <spec> "<title>" --work <kind> [--after <id>] [--needs a,b] [--why "ref=reason"]… [--pr X] [--task "<deliverable>"]…`. It takes the next integer, or with `--after 7` the next free letter (`7a`), writes the phase file from the template and the phase line. Give its deliverables as `--task`; then fill in its Goal, Outcome and files in the phase file.
- **Work that is its own spec** (a dependency with its own phases, a system other specs will use, another owner): spin it off ([Spin-off](references/spin-off.md)) and give the waiting phase the edge with `phase set <spec> <phase> --needs <its needs>,<new spec>`.
- **A [kind](references/phases.md#work-kinds), edge, PR group or gate that changed** uses `phase set <spec> <phase> --work <kind> | --why "ref=reason" | --needs … | --needs-merged … | --needs-deployed … | --same-files-as … | --pr X | --gate …` (`none` clears).
- **A newly discovered check** must [decide later work in one look](references/phases.md#when-a-check-earns-a-phase). Keep branch QA with the build. Leave routine release confirmation to the babysitter. For a real decision after release use one [revision](references/plan-changes.md#revise-existing-work-together) to separate the check, its wait on shipping code and the consumer's wait on the result. Preserve approvals separately.
- **More work of the same kind** can use `phase split <spec> <id> "<title>"… [--items "b:1,2 c:3"]`. The original keeps its id, file and ticked items; each title becomes a lettered part (`b` = first title) and takes the open items listed by `#N`. The output lists every ref that still points at the original: keep each one or retarget it to a part.
- **Mixed kinds or linked corrections** need a single revision. Give each destination its kind, move the open work and update affected waits and reasons together. Keep [pending design approval](references/plan-changes.md#move-a-pending-design-approval) before implementation and outward approval with setup. Preserve each bound question and verify the approval remains pending. Leave answered approvals intact.
- **Without Bun** on a file plan, follow the same id rules for independent changes. Copy the [flat template](references/templates.md), and put the `progress.md` line after the last line of that id's family. Never write a nested `- [ ] Phase …` line: the tools can't see it, and the doctor warns.

### Add supplementary files to a folder-shape phase if warranted

- If the current phase is folder-shape and the work has produced content that needs its own file (tier sub-plan, scratch analysis, wireframe, fixture notes), create a new supplementary file inside the phase folder with a descriptive name.
- Link to it from the phase's `plan.md` so resume picks it up when relevant.
- No ceremony required — this is a normal file write during update.

### Explicit prohibitions

- **Do NOT append a session log to `progress.md`.** Session content is routed: durable → ledger, phase-local → phase entry, ephemeral → `in-flight/phase-<id>.md` (at handoff).
- **Do NOT write implementation notes or prose guidance to `progress.md`.** Those belong in the phase entry's prose section.
- **Do NOT create a "Implementation Notes" or "TODO Later" section in `progress.md`.** Legacy specs may still have these; leave them alone (see `legacy-layout.md`).

## 5. Capture learnings into the ledger

Reflect on the session. For each item that emerged, classify it as **durable**, **phase-local**, or **ephemeral**:

### Durable (cross-phase) → new ledger entry

Learnings that will matter after this phase is done, or apply across multiple phases:

- **Approach changes / pivots** — decisions about how to implement something that should inform future work. Kind: `decision`.
- **Gotchas** — traps that bit you and would bite a future agent too. Kind: `gotcha`.
- **Standing principles** — rules of thumb that emerged ("always X before Y"). Kind: `principle`.
- **Domain facts** — how entities/features relate, how the data model really works, relationships you had to discover. Kind: `domain`.
- **Workarounds** — temporary fixes that will need revisiting. Kind: `workaround`.
- **Dead ends** — approaches that were tried and failed, with the reason (prevents future agents from re-trying them). Kind: `gotcha` (typically) or free-form.

For each, write `ledger/<kind>-<slug>.md` per [Ledger entry format](references/ledger.md#ledger-entry-format) (frontmatter, `applies-to` grammar — pick the narrowest correct scope; a `[phase N]`-only learning usually belongs in the phase entry instead) and [Write discipline](references/ledger.md#write-discipline) (update a near-duplicate in place; add the INDEX row). Body: 5–30 lines, the rule/fact + why it matters.

### Phase-local → write into the phase entry

Learnings that only matter for the current phase and won't forward-propagate:

- Add them to the phase entry's **"Phase-local notes"** section (or a free-form prose section inside the phase entry / the folder's `plan.md`).
- If the note is substantial enough to deserve its own file **and** the current phase is folder-shape, create a new supplementary file inside the phase folder instead.

### Ephemeral → stage for handoff

Half-built state, session-specific notes, "pick up from here" instructions, environment state that matters until the pending work is resumed:

- **Don't write these during update.** Stage them mentally for when `handoff.md` runs — that's where the phase's in-flight file gets written.
- If you're running update but the session isn't ending, ephemeral notes can be held in conversation context and written when handoff fires.

## 6. Update code-map.md

If this session introduced a new **load-bearing** file — one a future agent would need to know about to navigate the code — add a row to `code-map.md`:

### For files introduced by this spec

Append to the "Introduced by this spec" table:

```
| File | Role | Phase |
|------|------|-------|
| path/to/new-file.ts | <short role description> | phase <N> |
```

### For existing files the spec touched meaningfully

Append to the "Existing files touched" table:

```
| File | Why we care | Ledger |
|------|-------------|--------|
| path/to/existing.ts | <why it matters for this spec> | `ledger/<entry>.md` if relevant |
```

**Discipline: load-bearing only.** If the file is trivial CRUD, generated code, or follows an obvious pattern, skip it. The goal is a short list a new agent can scan in one screen.

## 7. Update frontmatter

Don't bump `updated:` for an ordinary session: parallel sessions on one spec each bumped it and collided on that line. It moves only with a status change (below) or a review or prep rewrite.

**On the board leave the status alone**: `finish` sets `active` with the first done task, and `done` once every phase is done and nothing waits for a PR. For a spec in files transition it if applicable, with `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts spec-status <spec> <status>`: it writes `status:` in `CLAUDE.md` on main. Report its line. A spec not yet on the default branch is refused (`land the spec first`): edit `status:` by hand in this tree instead. Without Bun, edit it by hand.

- Only ever write a value the project allows (SKILL.md → *Stage vs. status*). The spec-file hook blocks any other value.
- `draft` → `active`: first items checked off across any phase
- `active` → `done`: every phase is done (`spec.ts ready <name>` says no phase is left) and its PRs are merged. A crew drops a finished spec
- A legacy `in-progress` status counts as `active` — rewrite it to `active` on the next transition
- Print a notice when status transitions: "Status: draft → active"
- After a transition, run `bash ${CLAUDE_SKILL_DIR}/scripts/spec-bump.sh <spec-name>` (it bumps `updated:`, which stays in `CLAUDE.md`)

## 8. Report and nudge

After writing changes, print what was done. It opens with SKILL.md → *Reports*. When handoff runs this flow, skip this section and the next: handoff reports once. When a phase just completed, do §9 first and print one report that ends with its lines:

```
Updated: docs/specs/<name>/

Phase <N> — <Name>:
  ✓ Checked off <count> sub-items (now <done>/<total>)
  ✓ Added <count> ledger entries: <kind>-<slug>, <kind>-<slug>, ...
  ✓ Added <count> rows to code-map.md

Remaining in phase <N>:
- [ ] <next unchecked sub-item>
- [ ] <next unchecked sub-item>

Next phase: <N+1> — <Name> (not started)
```

If there are uncommitted changes, add:

```
You have uncommitted changes — consider committing the implementation + spec update together.
```

## 9. Close the phase

Outside a handoff: if `phase tick` just said `Phase <N> complete` (all its tasks are done), **do not just report it** — close the phase so the spec is resumable at the boundary and phase N's durable learnings reach the ledger:

1. Read [handoff.md](handoff.md) and run its *Reflect and redirect* and *Commit* sections, and stop there. Never `finish`: it gives the phase back and ends the session.
2. Send it as [*Send to origin*](references/send.md) says.
3. Print the `Remote:` line, then `Phase <N> complete — Phase <N+1> ready.` (or `All phases complete — see pr-opening.md for the PR gate.`), then the last line of `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts close-check <spec-name>` (SKILL.md → *Reports*; a crew worker skips it), and go on with whatever the session was doing.

Ending the session is a separate decision: `/spec handoff`, or execute mode's stopping rule.

## 10. Flat-to-folder promotion (opt-in)

If the current phase is a **flat file** and it has outgrown its scale — multiple tiers have emerged, supplementary diagrams are needed that don't fit inline, the file is getting uncomfortably long (rough heuristic: past ~200 lines or sub-structure is clearly forming) — offer to promote it to a folder.

### Promotion procedure (after user confirmation)

1. Create the folder: `phases/phase-<N>-<slug>/`
2. Create `phases/phase-<N>-<slug>/plan.md` with the flat file's entire content
3. Delete the old flat file `phases/phase-<N>-<slug>.md`
4. Update the pointer in `progress.md` from `phases/phase-<N>-<slug>.md` to `phases/phase-<N>-<slug>/plan.md`
5. The next resume/update session automatically uses the new folder path because `progress.md` is authoritative

A spec on the board keeps its flat phase files: its record names each file, and no command moves that path yet.

Reverse demotion (folder → flat file) is not automated. If it's ever needed, the user does it manually.

`phase split` refuses folder-shape phases: split those by hand, keeping the original id.
