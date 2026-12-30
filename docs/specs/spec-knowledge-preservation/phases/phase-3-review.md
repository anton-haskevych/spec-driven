---
work: code
code: true
---

# Phase 3 · Check every phase as a fresh worker

**Goal:** The integration architect reads each phase the way its worker will.

**Outcome:** The existing review panel catches a plan that looks complete but leaves a worker guessing.

**Files to touch** (relative to `skills/spec/`)

- `references/specialists.md`, and `review.md` only where it says what that reviewer gets
- The existing test that pins the specialist prompts, if the wording needs it

## Implementation guidance

**Moved to [phase 2](phase-2-reasoning.md) on 2026-12-30.** Anton wanted these small changes to ship together in PR #216.

This is a small prompt change. A phase in a real spec had complete benchmark steps, but the reason for the benchmark, the incidents behind it and what would change the decision had stayed in a chat. A review can miss that today, because the shared prompt names only the first open phase and nobody is asked whether a worker could decide from what is written.

Have the integration architect read every phase and what it links to. Ask one question: could someone who never saw the conversation do this phase and make its decisions? A finding names the wrong thing a worker could plausibly do and the source that is missing or contradicts. A short phase that says enough is fine. What no source holds stays unknown, and the reviewer never fills it in.

Try it once on the fictional catalog ([how to run it](../ledger/gotcha-exercise-guides-in-an-isolated-copy.md)): the copy without the cost's scope gets a finding, the clean copy gets none.

**Tried on 2026-12-30**, one run each with the Claude architect and the prompt as it ships. In one copy the phase said "Stay within three credits a month" and only the technical plan had the cost's scope. That was the first finding, rated high, with the worker who rejects the better reader as over budget. The untouched copy got no finding about cost. It got four small ones, each with a concrete mistake, such as saved inputs without a place. Codex was not tried.

**Left out:** comparing versions of the sources during a review, a new report or checklist, a sixth reviewer, new code.

See [release ownership and shared files](../pr-opening.md) before editing. Keep validation with the change that delivers the behavior.

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.
