# Phase 2p application council · 2026-12-12

Scope — private inspection and exact status maintenance through the real caller. Inputs were the application recon, preflight and referenced source. Three independent read-only Codex reviewers finished before implementation.

- layers owned long-term maintainability, proper layers and clean architecture.
- consistency owned failure recovery and approval races.
- proof owned clean code, smells and effective tests.

## Verdicts

| Question | layers | consistency | proof |
|---|---|---|---|
| Verdict | Amend | Amend | Amend tests |
| Risk | Silent downgrade and mixed snapshots | Work arriving during final lookup | Negative case stops before the gate |
| Change | Distinct status operation and same-view rows | Consume once, recheck after refs | Positive control and second post-commit query |

## Adopted

| Change | Evidence |
|---|---|
| Distinct internal pr-status operation with full paired scope comparison and single receipt consumption. No fallback. | layers, consistency. managed-board.ts:70–74,115–119 and pr-sync-request.ts:117–125. |
| Keep exact bytes, actor, tip and refs. Finish remote reads before last local lease, checkout and pending checks. | Both reviewers identified the ordering hazard in paired-pr-sync.ts:81–84. |
| Use one selected view. Keep recorded PRs and redacted pending work if files are unavailable or change. Skip files for cards and summaries. | layers, consistency and proof. page-request.ts:112–124. |
| Register the full positive change, replay refusal, drift on second post-commit observation, queue arrival during final refs and lost acknowledgement. | proof and consistency. board-command-fixture.ts:22–46 and pr-sync-observation-fixture.ts:17–23. |

## Not adopted, and why

No dissent. Verification of external service behavior and installed activation remains gated separately.
