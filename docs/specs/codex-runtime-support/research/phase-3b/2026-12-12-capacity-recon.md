# Phase 3b capacity recon · 2026-12-12

Rank 5/36, S, needs 2d and 4d complete. Active, open, two tasks. Base 032416c5306d688ceab7b56c54ea761f914878d6 matched all 176 plan files. One phase-exec wave. Independent Codex explorers seam (callers, leases, source coverage) and fixtures (tests, libraries and effects) returned static evidence. Owner verified the following against skills/spec/tools. No tests during recon.

## Seam

- runtime/codex/crew-registry-read.ts:38–74,103–132 requires both readers complete, calls refresh and current before participation and ignores other-spec registrations for capacity. crew-registry-capacity.ts:28–38,46–76,96–135 reads the roster unconditionally and discovers foreign repositories only from live paths. A quiet repository's reservation can vanish from the count. Lines 137–208 join by sessionKey, hold ambiguous titles and account for reserved workers once.
- crew/worker-authority.ts:72–131 verifies nonce, lease and selection but sees aggregate coverage. crew-worker-read.ts:89–112 projects those fields and requires complete board inputs. Preserve this separate writer gate. crew/managed-tick.ts:70–94 → managed-run-capacity.ts:10–29 → reservations.ts:62–132 refreshes under machine and workspace leases, checks unchanged bytes, counts local reservations and uses machine.ts:4–13.
- Paused WORK.md:14,32 and inventory.json agree with clean status-lane-caller 92a2d8fcd23507e0d25a470bb75c6d780bda8925. Compared 0539baf4..92a2d8fc. Registry diff only at 4de553d3157bd0c7824ae08d698352dfe4fcc9ac. Recover the common run derivation, registry runner seam and observation separation once. Its multi-handle statusRegistry/statusCapacity, status observations and two-worker fixture belong to 3c. Admission remains single-worker.
- No native checks. crew-registry.ts:31–50 reaches managed.ts:142–170. writer-pair.ts:103 → writer-host.ts:62 → runtime/claude/installation.ts:53 probes both installs. Keep those paths closed. See technical.md:121–127,174 and installed-worker.md:13–19 beside this note. A missing directory, unknown state or interrupted turn cannot release a slot.

## Reuse

runtime/sessions.ts:18–20, identity.ts:3–16 and read-sessions.ts:12–26,39–54 cover qualified identity and contradictory absence. Snapshot composition invokes supplied readers, so resolve participation first. Reuse reservationDocument, reservationOf, parseLaunchTitle, sessions/agents.ts:27–36 (display parser skips bad rows), sameHost and existing Result. Use Bun test, existing gitStub, registryFixture, offer, runtimeSession, real disposable files and locks. No new library or native transport needed.

## Testing estimate

First behavioral test in tests/crew-registry.test.ts with a complete local Codex source, verified absence of the peer and explicit machine inventory. Expect successful read and zero non-Git runner calls. Current validNative rejects absence. Run bun test ./skills/spec/tools/tests/crew-registry.test.ts. Also challenge missing evidence with a throwing recording runner. The old test at 132–151 relabels cached data instead of reserving. Use reserveOnMachine and workerAuthority with a fresh read. Tripwire covers Git only (tests/real-git/tripwire.ts:3–12). No shared registration changes.

Files are 209 capacity, 135 read, 132 authority and 205 test lines. Split the large inspection function while touching it and keep the fixture in a dedicated capacity test helper if needed. Legacy paired receipt tests depend on the direct machineCapacity API (tests/fixtures/codex-lifecycle/worker-follow.ts:53–72, tests/worker-receipt-fixture.ts:43–47). Their roster is intercepted in memory. Historical Git registry callers such as tests/crew-registry-git.ts:33–43 supply no explicit inventory. No authorization to run the surrounding installed labs.
