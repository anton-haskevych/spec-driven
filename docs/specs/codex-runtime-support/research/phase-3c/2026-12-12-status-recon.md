# Phase 3c · One crew's status · 2026-12-12

Rank 6/36, T. Native owner session-b9cf2054, clean 032416c5306d688ceab7b56c54ea761f914878d6. All 176 frozen paths and hashes match. Both 2d and 4d complete. No stale flag, parked note or other 3c task. Private source work only. Paths below relative to skills/spec/tools.

## Seam

One phase-exec wave, independent Codex readers seam (policy, runtime and library tools) and fixtures (test surface, recovery and isolation). Both returned source findings only. Checked both against source and ast-grep export outlines. No outstanding exploration question.

- Only tests/crew-status-child.ts:84 invokes runtime/codex/crew-status.ts:26–85. It checks active request, unique controller, record tip, registration, freshness and plan version, then pins scope and refreshes. crew/managed-world.ts:64–81,120–146 validates joined projections and stale metadata. crew/managed-tick.ts:119–155 compares selections around observation. The launching tick is separate at 182–192.
- crew/managed-check.ts:28–69 matches each observer and returns reconciliation for unresolved rows. crew/managed-status.ts:15–42 prints a bare reconcile, hiding the nature of the hold. crew/managed-worker-question.ts:58–101 binds the registered writer preview. crew/managed-tick-picks.ts:81–134 already excludes busy work and accounts for capacity.
- tests/crew-status-git.ts:36–53,79–110 has two trees but one reservation. The child at 30–35,58,84 selects the first worker and reaches runtime/codex/managed.ts:157–170, including forbidden host discovery. Never run the original fixture. No runtime command dispatch.

## Reuse

- Verified clean recovery HEAD 92a2d8fcd23507e0d25a470bb75c6d780bda8925 over 0539baf4f8b382596cc19fb6e42cca980021461a against paused WORK.md:14,32 and inventory.json:80–88. Recover only the paired observation behavior from its tests/crew-status-git.ts:211–233. Keep distinct recorded handles, registrations and checkouts, one question, waiting second worker, repeatability, private output and unchanged state. Leave its lifecycle trial and registry changes behind.
- Use tests/crew-observer-fixture.ts:5–17 for typed call history, tests/runtime-claim-factories.ts:9–12 for session rows and tests/git-repo.ts:80–104 for an isolated file origin and cleanup. Bun 1.4.4, existing Bun test matchers and Node structural comparisons suffice. No new transport.
- No registry reader (runtime/codex/crew-registry-read.ts:122 → crew-registry-capacity.ts:46–48,98) or writer pair (writer-pair.ts:103 → writer-host.ts:62 → runtime/claude/installation.ts:53). Those calls can probe the forbidden host. 3b and 2j own them, 3g owns live composition.

## Testing estimate

First test in tests/crew-status.test.ts with a typed outcome-unknown reservation using the offer factory at tests/crew-tick-fixture.ts:25 and a held CrewCheck. Expect an explicit uncertainty explanation on its slot. Current renderer stops at reconcile. Run bun test ./skills/spec/tools/tests/crew-status.test.ts. Then exercise the exact registered private status case (tests/crew-entry-git.ts:12–17) only after replacing native session reads with a recording double. Check both samples, both observers, no actions, stale controller and plan, unavailable evidence, one free lane and two held lanes.

No file near 250 lines (43 renderer, 86 adapter, 90 child, 113 Git). Split long fixture setup while editing. Existing pure renderer needs no extraction. Lease-backed reads can normalize reservations (crew/reservations.ts:56–96). Check canonical bytes and durable evidence, avoid claiming zero transient I/O. Installed group T proof remains open.
