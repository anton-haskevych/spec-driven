# Phase 2 cloud council, 2026-12-29

Scope covers delivery credit across scheduling, placement and handoff.
Architecture followed the full caller for layers and maintainability.
Evidence checked compatibility, clean code and the owner of merge credit.
Replay checked caller coverage, fixture isolation and failure modes.
Inputs were source at 4aaa96d8, phase 2, the resume recon and both preflights.

## Verdicts

| Question | Architecture | Evidence | Replay |
| --- | --- | --- | --- |
| Design | Preserve dependency waits | Separate unknown from owing | Separate prediction from publication |
| Blind spot | Missing final PR | Older lane head | Second board read and sender |

## Adopted

| Change | Why |
| --- | --- |
| Inject containment for legacy credit, match number and merge, include archived heads, keep bare history, block ambiguous cuts and settlement | All three. plan/pr-sync.ts:196–206 omits lane heads. plan/delivery-history.ts:43–47 lets one bare task hide another commit. Test phase group after filing, contained, outside, unreadable and mixed evidence. |
| Use published history once for a pass. Leave Git fetches with continuation. Recheck at placement, after claim and before dispatch. Check the exact lane on one snapshot at handoff. | All three. plan/merge-proof.ts:99–120 can fetch. crew/actions/launch-cloud.ts:32–48 crosses multiple reads. plan/lane-delivery.ts:57–59 mixes two. |
| Keep per-group occupancy and unfinished producers in awaited work. Carry the hold separately from a first-heard notice and suppress only competing advice. | Architecture and evidence. crew/pick.ts:93–135 checks occupancy first. crew/read-landed-work.ts:145 skips a missing final PR. commands/crew/tick-crew.ts:158–165 repeats ordinary lines. |
| Use actual passes with free slots and assignment, the same mutable board at placement, an isolated origin and provider doubles on both runners. Check deliverPhase while the claim is held, before and after continuation. Record fresh agent observations separately. | Replay. tests/crew-in-hub.ts:54–58 supplies only the first read. tests/release-repo.ts:91–103 cleans claims. tests/release-crew.ts:105–122 flushes the sender. |

## Not adopted, and why

No competing proposal. Keep the existing foreground writer and release ordering.
