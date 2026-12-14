# INT6 review of remaining work and public delivery

December 12, 2026. Baseline `a0972e8c`. The previous run integrated 2.89.0 and ten implementation phases. Nineteen of 45 are complete. The remaining 26 include seven handoffs awaiting integration and 19 fresh assignments. These counts describe implementation at rotation. Use [progress](../../progress.md) for live status.

## Council and code check

The architecture, release engineering and compatibility reviewers examined `8e351969`. The follow-up checked their findings against INT6. All three favored a single public plugin, a shared scheduler and evidence from the installed user request.

- **Architecture.** `crew/managed-world.ts` still enumerates the two runtimes. `crew/worker-authority.ts` already validates configured sources against claims, jobs and reservations. Derive participation from that evidence. Keep validation of supported identities at the boundary. Adding a host should require native bindings and tests without a second scheduler.
- **Compatibility.** `runtime/codex/crew-status.ts` requires complete coverage even where capacity accepts verified absence for a nonparticipant. Compose the same evidence and test both decisions. The later 2j project path prepares writer selection before catalog lookup. Preserve mixed-writer checks. Inspect actual callers before extending it.
- **Delivery.** `runtime/codex/crew-registry.ts` returns pending and the private crew entry accepts resume and confirmation only. The isolated local execution path cannot certify a fresh managed crew. Project persona selection during execution is a potential earlier use, but current public prep and review lack bindings. Verify any proposed use during confirmed execution without exposing it in orientation or ordinary chat.

## Disposition of the 26 open phases

Retain the existing ranks. No two phases have identical outcomes. Avoid duplicate implementation by integrating the following completed worker tips once, after checking ancestry, actual changes and the current plan. Verify each gap against the new base before accepting completion. Do not overwrite the revised plan with older worker docs.

| Phase | Local tip | Remaining integration decision |
|---|---|---|
| 3e | `eb3f7dd3` | Carry dispatch evidence separately from reviewer capacity through restart. Exercise actual attention routing. |
| 2g | `b6d3d8ce` | Verify approved export and interrupted unjoin history against the integrated board. |
| 2h | `85bccf28` | Reconcile receipts with 2f and register the standalone Git cases. |
| 2i | `8ea7c666` | Preserve exact question ID and optional version through restart after 2h. |
| 2p | `c05490f5` | Connect the approved PR sender separately from read-only page and record inspection. |
| 3k | `7be7d882` | Bind the real caller to exact-head checks, external policy and hold decisions. Simulated closure remains limited evidence. |
| 4e | `e4d12c3a` | Register the four exported cases and verify wording through card readback and same-session prep. |

| Fresh assignments | Why they remain distinct |
|---|---|
| 2k, 2l, 2m, 2n, 2o | Confirmed pickup, sync resolution, exactly-once handoff, reviewed lane publication and safe release have separate authorities and failure points. Reuse the preserved 2m tests and interrupted 2n merge. |
| 3g, 3f, 3h | One real start, exact-turn shutdown and one verified refill. Reuse 3b–3e. Prove them together before adoption. |
| 3i, 3j, 3l, 3m | Concurrent capacity, board-wide scheduling, babysitter ownership and unattended close each expand authority. |
| 4f, 4g, 4h, 3n, 3o, 4i | Creation, plan publication, panel decisions, spin-off routing, independent reviewer delivery and findings publication use different evidence. |
| 6 | Enforce accumulated parity and release evidence in CI. Keep feature checks with their owners. |

**Next at INT6.** Start rank 8, 2k, in P. In parallel assign a single integration owner to rank 10, 3e, in S. Do not start another P writer. Use free capacity only when the ranked queue and a disjoint checkout, files and group permit it. Recheck 3g after 2k, 3f after 3e and 4f after 4e. The [public delivery rules](../../pr-opening.md#public-delivery) keep each result accountable through adoption and release.
