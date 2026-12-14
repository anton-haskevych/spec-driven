# Rank 5/36 · Phase 3b · group S · registry callers

One phase-exec wave, independent Codex explorers callers and gitproof. Both finished read-only before planning. Paths below are relative to skills/spec/tools. Owner checked the graph against 71d2fe0a on 032416c5. All 176 plan files plus four existing notes verified. Active, needs 2d and 4d done, two open tasks and no parked note. Compared paused WORK.md lines 14 and 32 and inventory.json lines 80–88 to clean 92a2d8fc. Only registry change since 0539baf4 was 4de553d3. Its registeredRun already exists at runtime/codex/crew-registry-read.ts:116. No reimport. Multi-worker status stays with 3c.

## Seam

- crew-registry-read.ts:123–144 declines the old signature. tests/crew-registry-git.ts:40,45, crew-worker-lifecycle-git.ts:88,141,195,330,372 and crew-worker-setup-git.ts:227 still use it. tests/crew-capacity-fixture.ts:49 intentionally omits evidence. The active workspace changes across calls at lifecycle:200,239,327 and controller.current changes at 119,192.
- runtime/codex/crew-registry.ts:21–50 discovers a daemon and paired readers before making an unusable reader. Callers supply only request and catalog. crew-worker.ts:98 precedes its further discovery. Separate wrappers and tests/fixtures/codex-lifecycle/crew-register.ts:33–41 can open delivery earlier. Never exercise a real catalog. writer-pair.ts:103 → writer-host.ts:62 → runtime/claude/installation.ts:53 remains excluded.
- crew-delivery-archive.ts:70 and crew-delivery-recovery.ts:54 reconstruct from reservation.generation. crew/worker-authority.ts:118 requires capacityScope equality but the generation at crew-registry-read.ts:118 omits that scope. crew-worker-read.ts:89–112 requires complete board sources independently. crew/managed-tick.ts:70–94 and managed-run-capacity.ts:10–29 exercise authority inside both locks. reservations.ts:78–88 still has a late lock loss window.

## Reuse

tests/crew-registry-fixture.ts:13–29 supplies busy root, paired coverage and mutable live data. tests/crew-capacity-fixture.ts:38–76 demonstrates typed CapacityReader and recorded attempts. Keep machine and configured sources independent of observed rows. Use existing Bun test, structuredClone, Bun.CryptoHasher, git-repo.ts:6–19,80–103 isolated local roots and crew-worker-lifecycle-fixture.ts:22–66 injected start, observation, board and cleanup. No runtime or library addition.

## Testing estimate

First red with bun test ./skills/spec/tools/tests/crew-tick.git.test.ts -t 'only a current published main-checkout registration' after audit. Expect unwrap at crew-registry-git.ts:42 to report pending. No setup extraction required. Then cover lost acknowledgements, archive and restart with existing injected fixtures. Setup:145–174 launches a child whose source root cannot reside inside the freshly created private catalog, see crew-delivery.ts:99–112. Check separately. Avoid installed labs, real processes and uncontrolled runners. Tripwire detects Git only. The allowlist at tests/real-git-allowlist.test.ts:31–53 prevents new Git roots. Lifecycle already 567 lines, setup 243, authority 246, capacity 224. Shrink touched glue. Keep the duplicate fake roster and native I/O out of the reusable test input.
