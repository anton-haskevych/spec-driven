# PR opening for Ship completed phases

## Spec state

Six code phases, two releases. Use the existing workflow to ship this feature.
- **A, phase 1.** Ship independently to main first. On a fresh named run the overseer sets `--ship-alone A` at start. Check the actual saved layout on resume.
- **B, phases 2 → 3 → 3a → 4 → 4a.** One integration PR after the final phase. Use A's merged code before editing dependent paths. The overseer coordinates that handoff. A completed phase alone cannot prove that A reached main.
- **Bootstrap with the installed workflow.** Before ordinary refill, use controller-bound `phase park` on 2 with the operational question “Which verified merge on main delivered A?” The overseer owns this answer. Preserve any existing question. Confirm the park excludes 2 while A and its babysitter remain eligible. A single skipped refill expires and a run pause stops the sitter too.
- Keep 2 parked through handoff, green review holds and controller transfer. Only after verifying A's PR, reviewed head and merge commit on origin's default branch, answer that question with the evidence and resume ordinary scheduling. Preserve any separate pause. The B worker integrates that main revision using the normal lane procedure before edits. Check the resulting tree even for squash. This handoff uses no feature under construction.
- Keep the user's existing shipping instructions. Verify installed behavior separately after an authorized release. Track any pending results with the release owner. Install B in Codex too before the first early release: that release shuts older versions out of its spec.

## Pre-PR checks

- [ ] gate: pre-pr
- [ ] Both releases use the actual combined candidate. Confirm the current main comparison, full head, relevant checks and delivery scope. Use isolated fixture remotes and no customer records or real production actions.
- [x] A exercises creation, refinement and overseer startup or resume on both hosts. Keep the existing review panel. Small sequential plans need no extra agent. Local Playwright and available remote sandbox tests stay with implementation.
- [x] A reproduces the circular wait, repairs an unclaimed plan through the ordinary controller and verifies an unaffected lane can start. Preserve open questions, protected operations, completed evidence and dependent waits. Refuse a conflicting edit without changing either owner's work.
- [ ] B proves two completed phases and three untouched phases can open exactly one reviewed PR. Reject finished-looking work with an unexplained change, missing evidence, unfinished phase, competing writer or unconfirmed publication before opening.
- [ ] B shows no later worker starting and nothing but the PR's sitter moving the integration branch while checks or review are pending. Lanes stay free. Include a restart. Exercise the held waiter with zero jobs, an approved review, a fix and renewed checks. A closure or lost reply cannot grant a merge.
- [ ] B carries a request made while a worker runs to an open PR without a second request, and names what it waits for.
- [ ] B refuses a claim taken between the recorded merge and the continuation.
- [ ] B continues after a merge with a half-built phase left out, and a worker finishes it afterwards.
- [ ] Every state that holds a spec has a tested way out: fix, invalid seal, closed PR, changed head, lost reply, overseer gone.
- [ ] B observes a merge via the sitter and externally. Confirm recovery on retained and deleted branches, a squash merge, a lost reply and a missing checkout. Verify correct phase membership and PR text on the next numbered release, including a reused lane.
- [ ] B replays the anonymized mixed plan from [wave 4](research/2026-12-20-wave-4-overseer-startup.md). Preserve prior and independent deliveries, approval holds and real pending checks. No verification, deployment or activation is implied by the merge.
- [ ] Both releases check compatibility with existing records and pinned participants, plus the unchanged ordinary final and independent PR routes. Report unverified live behavior separately.
