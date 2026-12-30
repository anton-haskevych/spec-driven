---
created: 2026-12-29T19:08:09-08:00
updated: 2026-12-29T20:01:50-08:00
status: draft
area: [tools, tests]
domain: [spec-workflow, runtime-integration]
scope: [improvement, refactor]
related:
  - overseer-recovery: its named look, revision receipts and refusal of assigned work are changed here
  - cloud-workers: owns the cloud start, this spec changes what is sent before it
  - workflow-context: also edits dispatch.ts
  - cloud-worker-choice: also edits cloud-steps.ts
  - ship-completed-phases: also edits plan/revision/save.ts
  - work-kinds: also edits graph/nodes.ts
  - session-identity-and-handoffs: owns the saved hand-off note and the baseline this spec copies
  - fast-spec-operations: built the hub and background sender this spec makes every command use
  - fast-and-reliable-workflow: finished, narrowed single-plan reads that still visit every worktree
---

# Local-First Commands Spec

Commands answer from the hub on this Mac. One background sync talks to GitHub. Six overseers share one search instead of each making their own.

## Files

| File | Purpose |
|---|---|
| `product-brief.md` | Business intent, approved by Anton |
| `design.md` | Where the time goes, the target with six overseers, decisions, what was cut |
| `technical.md` | Contracts, reused code, traps |
| `progress.md` | Stub. The plan is on the board |
| `pr-opening.md` | Release order and checks |
| `code-map.md` | Load-bearing files |
| `phases/` | One file per phase |
| `ledger/INDEX.md` | Learnings, scan first |
| `research/` | Measurements and four explorer reports, whole |

## Relationship to code

This is a design document. Current behavior is in the code and in `AGENTS.md`.

## Requested deliverables

What Anton asked for on 2026-12-29. Keep every label through planning and revision. [D1] and [D4] are answered in `design.md` and `research/`, the others by tasks that carry their label.

- [D1] Map one plan change from the request to where it ends, with the time spent at each boundary.
- [D2] Planning commands answer in under a second, also under heavy load. "If you are just syncing the information, we are not doing any heavy computations here."
- [D3] Cost does not grow with the number of worktrees. "What if we have 100, 200, 300? You see this O(n) problem."
- [D4] Look past the one slow command: find the other commands and workflows with the same fault.
- [D5] Ports and adapters, so SQLite serves "fast testing, verification, and things running in general", and mirroring to GitHub runs elsewhere.
- [D6] The local mirror is checked regularly for being up to date, "like every action hook or time polling, just making sure that we are not missing anything".
- [D7] Local and cloud workers both work with it. Cloud workers "are controlled by a local overseer in local hooks. We need to make sure that we have that integration properly set up."
- [D8] Lint and custom rules enforce it "so that we don't get rot back". "Nothing else is allowed except this one approved path of doing things."
- [D9] Efficient scanning where scanning stays. "I'm pretty sure our listing scanning is not efficient enough."
- [D10] The main target, in his words: "What if you have 6 overseers working on separate specs? Let's say 3 of them are separate specs, 2 of them are closely related, and the third one is something they're not sure about. They all communicate with each other, and each of them has 1 to 3 phases running in parallel, blended, whether it's a cloud or local environment. We need all of them to be fast and performance-efficient, not consuming too many resources."

## What is decided and what is only proposed

**Decided by Anton:**
- The team may see a change late: "Even if he sees it 2 or 3 minutes later, it's not a huge issue."
- He accepted the keep and cut list ("I kind of agree with your plan, yeah", then "go"). Keep worktree facts in the hub, local saves with later delivery, and separate local and remote access. Claims, cloud starts, merges and releases stay live. No local server, no full copy of GitHub, faster code pushes later. He first suggested a small server himself. The reason for leaving it out is that every session already shares the SQLite file. Reopen it if research shows SQLite with a helper process started on demand cannot keep the mirror fresh.

- Overseers may message each other freely. The agent had proposed "direct messages stay for decisions" (wave 2 snapshot). Anton turned that down on 2026-12-29: "No, no, no, no, it's fine. You're being overly strict." Shared status in the hub is there so nobody has to ask, not to stop anybody from asking.

- **Tell, don't block.** "I would much rather prefer to notify workers that something happened and see if he wants to take action on it (or a worker or overseer), rather than just blocking something." And: "we shouldn't prohibit something like this one rule." Before adding any restriction to this work, name who asked for it or the incident it answers.
- **Cut on 2026-12-29** ("definitely cut them"): blocking a phase until its plan change is sent, refusing the second of two edits, a machine limit for background Git, printing the age of data on every answer, warning overseers about shared files, timing every command before and after each phase.
- **The temporary locks during a plan change go.** Anton: "I don't think that this sort of clash ever happened." The decision that added them (`overseer-recovery/ledger/decision-revision-identity.md`) names a possible race and no case.

- **Claims don't have to stay live** (2026-12-29, changes the list above). "Couldn't we just get around with eventual consistency? [...] even if we are talking about a 5-10-minute delay, it's fine." Phase 7aa. Cloud starts, pushes, PRs and merges stay live.
- **Crew commands have to be fast with eight overseers at once** (2026-12-29): "I would love my crew commands and operations to be faster because it would speed up the whole process of me and Taras just doing whatever development we are up to." Phase 7a.

**Decided by the agent, easy to change:**
- The refusal to change a phase somebody works on goes too, because it is the same kind of block. The worker is told.
- A saved plan change does not stop sessions on older plugin versions. See `technical.md`.
- Unsent changes don't hold a start on this Mac either: they are sent first. It is the block Anton cut, in another place.

**Corrections to earlier statements:** Git LFS explains the failed push and not the two minutes, which are mostly worktree scans. A busy Mac is not the main reason `status` takes over a second: it loads every spec to show one.

**Wrong numbers in the wave 0 snapshot:** its medians for `ready` (116 s), `plan apply` (83 s) and `trees` (25 s) come from calls that also ran other commands. Don't plan from them. Measured alone on 2026-12-29 with 2.119.1 at load 40: `ready <spec>` 1.2 s, `board ready --for me --json` 8.4 s. `plan apply` and `trees prune` have no clean measurement yet.

## Words

Hexagonal architecture: commands use ports, adapters do the outside work. Deny by default: only listed folders may call Git or GitHub. Read model: the hub's local copy that commands read. Transactional outbox: changes saved locally, sent later. Fitness function: a test that fails when the architecture is broken. Ratchet: the list of old violations only gets shorter.
