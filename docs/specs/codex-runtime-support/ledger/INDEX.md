# Ledger Index (layout v1)

## Gotchas

- `gotcha-ordinary-planning-recovery.md` — [phase 6a, phase 6] — distinguish a refused write from an uncertain plan publication

- `gotcha-crew-input-visibility.md` — [phase 6] — read the same acknowledged turn when the input page is initially empty

- `gotcha-ordinary-selection.md` — [phase 6] — bind the selected spec and phase before changing checkout

- `gotcha-crew-lane-coverage.md` — [phase 6] — verify both destination refs, stamped handoff, archive and effective note at refill
- `gotcha-worker-group-exit.md` — [phase 3f, phase 3h, phase 6] — verify process group exit separately from foreground completion and archived history

- `gotcha-parity-receipts.md` — [phase 6] — compare distinct inputs and accepted changes with registered passes and the executing package

- `gotcha-handoff-outbox.md` — [phase 2s, phase 6] — refresh the writer after verified note recovery and resume interrupted release separately

- `gotcha-pr-attempt.md` — [phase 3m, phase 6] — reconcile the original PR attempt against actual merge and release evidence

- `gotcha-pickup-claim-lock.md` — [phase 2q, phase 2r, phase 2s, phase 6] — recheck the offer against the guarded claim read

- `gotcha-held-receiver-inventory.md` — [phase 3k, phase 3l, phase 6] — count witnessed receivers only during exact held reconciliation

- `gotcha-held-pr-approval.md` — [phase 3l, phase 3m, phase 6] — separate original confirmation from current PR evidence
- `gotcha-board-question-scope.md` — [phase 3j, phase 3l, phase 6] — scope peer questions to registered targets and actors

- `gotcha-reservation-instance.md` — [phase 3i, phase 3j, phase 3l] — preserve unchanged workers across verified sibling writes

- `gotcha-refill-release.md` — [phase 3h, phase 3i, phase 6] — require verified release and archive separately before refill

- `gotcha-joined-controller.md` — [phase 3g, phase 3h, phase 3i, phase 3j, phase 6] — recheck competing registrations on retry and preserve the original generation during recovery

- `gotcha-run-notice.md` — [phase 3gb] — preserve the pinned run while recording intervention receipts
- `gotcha-independent-execution.md` — [phase 3ga, phase 3g, phase 3h, phase 6] — the daemon can miss live Desktop controllers and standalone execution roots
- `gotcha-machine-membership.md` — [phase 3ga, phase 3g, phase 3h, phase 3i, phase 6] — refresh the machine census independently of original worker identity

- `gotcha-planning-offer.md` — [phase 4l, phase 6] — use the bound offer and verified delivery to distinguish local and managed review
- `gotcha-review-delta.md` — [phase 4k, phase 4l, phase 6] — verify the full correction set and retain the last real fork answer

- `gotcha-review-attempt.md` — [phase 4i, phase 6] — protect the findings child even if a lost send leaves the old base visible

- `gotcha-plan-attempt.md` — [phase 4g, phase 4i, phase 6] — verify the exact publication and original approval before recovery

- `gotcha-release-child.md` — [phase 2o, phase 3h] — verify the exact registration deletion during release recovery

- `gotcha-review-input.md` — [phase 3o, phase 4i, phase 6] — bind the explicit review skill only on the routed first turn

- `gotcha-prep-root.md` — [phase 3n, phase 3o, phase 6] — bind the fresh author separately from the launch attempt
- `gotcha-lane-attempt.md` — [phase 2n, phase 2o] — reconcile exact refs from the original lane attempt before preparing another send
- `gotcha-lane-rejection.md` — [phase 2t, phase 6] — preserve atomic rejection evidence before retrying a moved spec lease

- `gotcha-review-acknowledgment.md` — [phase 4h, phase 4i, phase 3o, phase 6] — reverify the original panel and findings child after an interrupted acknowledgment

- `gotcha-question-restart-evidence.md` — [phase 2i, phase 3j, phase 6] — preserve the exact selector and verify observed restart history

- `gotcha-publication-destination.md` — [phase 2m] — retain the prepared docs commit and verify the actual destination before retry

- `gotcha-creation-diff.md` — [phase 4f] — ensure the approved draft survives reconstruction from changed paths

- `gotcha-idea-attempt.md` — [phase 4j, phase 4l, phase 2w, phase 6] — verify the actual idea commit before acknowledging a retry

- `gotcha-idea-quote-framing.md` — [phase 4e, phase 4f, phase 4g, phase 6] — preserve source text separately from duplicate keys and actor checks

- `gotcha-completed-handoff-recovery.md` — [phase 2f, phase 6] — verify the published chain before archiving completed transfers

- `gotcha-session-host-collisions.md` — [phase 2c, phase 2d, phase 2e, phase 2f, phase 3b] — scope session equality to its machine and match the remote holder

- `gotcha-codex-plugin-hook-review.md` — [phase 4c, phase 4d, phase 6] — verify the selected installation and hook trust separately from marketplace publication

- `gotcha-native-phase-orientation.md` — [phase 4, phase 4d, phase 2f] — a pack cannot grant another operation or select another phase

- `gotcha-pilot-worktree-filter.md` — [phase 2a, phase 2d, phase 4d] — filtered worktree lists can hide linked checkouts

- `gotcha-recon-fork-metadata.md` — [phase 2a, phase 2c, phase 4d] — recon children can also carry copied history

- `gotcha-pilot-cwd-aliases.md` — [phase 2, phase 2a, phase 2c, phase 2d, phase 4d] — resolve competitor cwd before judging occupation

- `gotcha-native-install-evicts-previous-cache.md` — [phase 1, phase 2, phase 4, phase 6] — native old paths can disappear; use fresh-session recovery
- `gotcha-native-interrupt-needs-terminal-cleanup.md` — [phase 1, phase 3b, phase 6] — interrupt acknowledgement does not prove descendant cleanup
- `gotcha-bun-docs-exceed-installed-api.md` — [general] — verify installed Bun APIs and bound socket cleanup
- `gotcha-codex-session-launch-needs-worktree-and-boot.md` — [general] — verify native cwd and actual candidate boot context
- `gotcha-old-readers-ignore-runtime-claims.md` — [phase 2+] — ordinary resume can load an older Claude plugin that cannot protect Codex claims

- `gotcha-pr-status-approval.md` — [phase 2p] — compare status semantically, pin approved bytes and check pending work after the final remote read
- `gotcha-opening-reply.md` — [phase 2u, phase 6] — bind the landed question to the original ask before accepting an adjacent answer
- `gotcha-plan-instruction.md` — [phase 2v, phase 6] — preserve argument boundaries and original turn through registration cleanup

- `gotcha-progress-replay.md` — [phase 2r, phase 2s, phase 6] — guard relative file selectors and compare the original joined task before clearing a receipt
- `gotcha-selected-receiver.md` — [phase 3p, phase 6] — keep the first receiver in writer checks while launching a second row
- `gotcha-run-dispatches.md` — [phase 3gc, phase 3m, phase 6] — separate one request from its dispatches and require verified closure before refill

- `gotcha-card-instruction.md` — [phase 2w, phase 6] — bind supplied source metadata before deriving defaults

## Principles

- `principle-claim-projection-is-not-a-write-model.md` — [phase 2, phase 2b, phase 2d, phase 2e, phase 3b, phase 6] — preserve raw documents separately from policy projections
- `principle-unknown-never-means-free.md` — [general] — unknown evidence cannot release work

## Decisions

- `decision-codex-continuation.md` — [phase 6b] — verify fresh Codex pickup and track live cross-host transfer separately

- `decision-exclusive-crew-writers.md` — [phase 2j, phase 3ga, phase 3gc, phase 6] — verify exclusive Codex project participation for the disposable joined crew

- `decision-confirmation-parity.md` — [general] — CP1 honors one scoped request through worker close and refill, preserving real decisions and existing gates

- `decision-blocker-isolation.md` — [general] — immediate independent progress, three minutes for delegated choices only, scoped parking and verified recovery

- `decision-execution-capacity.md` — [general] — six execution workers machine-wide, reusable delegation support and mandatory execution reviews

- `decision-public-adoption.md` — [general] — one public plugin, shared policy, ordinary entry coverage and independent acceptance records

- `decision-overseer-first.md` — [general] — parallel development from accepted foundations, one Codex worker before crew expansion, separate installed gates

- `decision-compatible-writers.md` — [phase 2d, phase 2e, phase 2f, phase 3b, phase 3c, phase 6] — require compatible installs and one restart of older spec sessions

- `decision-deliver-value-incrementally.md` — [general, load-bearing] — existing specs first, verified improvements across sessions
- `decision-native-host-updates-only.md` — [general] — native hosts own updates; Phase 5 stays withdrawn
- `decision-use-native-updates.md` — [phase 1, phase 2, phase 4, phase 6] — native updates with fresh-session recovery; no custom retention
- `decision-plugin-updates-preserve-session-versions.md` — [phase 1, phase 4, phase 5, phase 6] — superseded release requirement; retain historical evidence
- `decision-runtime-boundaries.md` — [general] — one shared workflow, adapters at native boundaries
- `decision-source-based-immutable-releases.md` — [general] — source-contained native assets; existing release mechanisms only
