# Phase 3k council on the plan · 2026-12-12

Scope — exact interactive PR launch and a separately authorized local simulation through close.

- review_authority, release maintainer, owned approval safety and long-term maintainability.
- review_layers, architecture reviewer, owned proper layers, duplicated policy and clean architecture.
- review_proof, failure-injection engineer, owned smells, clean code and diagnostic coverage.

All three independent Codex reviewers read the amended plan and recon together as separate read-only assignments. Inputs include the adjacent notes, launch/interactive-{pr,hold}.ts, ../babysit.md, ../principles.md and the phase entry. Paths relative to skills/spec/tools. No reviewer ran checks or wrote files.

## Verdicts

| Question | review_authority | review_layers | review_proof |
|---|---|---|---|
| Proceed unchanged? | Revise, avoid changing installed holds | Revise, injection is sound | Amend, evidence may disappear |
| What hurts? | Current review can hide an earlier hold | Missing exclusions mistaken for empty | Top-level metadata lost on replan |
| Change | Pin delivery separately from permission | Reuse the PR summary and avoid crew imports | Test same verdict with different counts and revocation |
| Biggest risk | Approval replacing delivery | Excluded failures stopping launch | Authority drift and false close after lost reply |

## Adopted before implementation

| Amendment | Reason verified in source |
|---|---|
| Carry optional checksHead and external patterns on the detailed PR. Compare board counts and verdict only with known policy. Require explicit provenance in the simulation. | All three. board/load.ts:177–196 drops patterns, interactive-hold.ts:128–147 has none and continuation-entry.ts:125–127 keeps pr across both reads. |
| First test real matched green, then only stale head. Independently change counts, verdict and one phase. Retain current red and excluded failure controls. | board/flight-pr.ts:52–58,81–87 reduces checks and drives advice. Equal summaries do not prove identity. |
| Compare a detached delivered target and base to fresh authority after the read. Never rerun free-tree eligibility on an active receiver. | interactive.ts:95–102 preserves effective mode. interactive-pr.ts:113–114 rejects even that receiver. |
| Require explicit method and gate decision, fresh exact merged observation, released claim, positive close evidence and matching deployment. Lost response stays pending after one recorded call. | crew/held-pr-close-out.ts:145–159 binds live status to merge commit. Its fallback method is unsuitable for this simulation. |
| Separate fast simulation tests and disposable Git recording. | tests/launch-interactive-pr.test.ts:198 leaves little room. No changes to the allowlist. |

## Not adopted, and why

The sibling module suggested conditionally by authority and layers is outside the exclusive paths. Keep the small policy under the 250-line cap in interactive-pr.ts. Leave installed controller and native dispatch unchanged. No decision forks.
