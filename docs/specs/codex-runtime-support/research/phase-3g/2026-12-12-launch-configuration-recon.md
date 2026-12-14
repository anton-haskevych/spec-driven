# Phase 3g · Execution capacity and delegation · 2026-12-12

One independent read-only Codex wave at c561cabb. recon_launch followed the installed entry and dispatch record. recon_slots traced the scheduler, coverage and tests. Both finished. Paths start in skills/spec/tools with C for runtime/codex.

## Seam

- C/crew-worker.ts:83–104,162–172 opens C/crew-worker-host.ts:39–78 for both operations. C/crew-registry.ts:6–13 deliberately stops before host discovery. C/crew-worker-host.ts:93–131 supplies a sender and world but no spare-reviewer reader. Keep the inventory and C/worker-decision.ts:19–42 request identity holds.
- C/worker-lifecycle.ts:31–44 and C/world-schedule.ts:79–90 forward the challenge. C/worker-start.ts:162–196 names the root before the challenge. C/worker-dispatch.ts:37–85 relies on its callback to arm the accepted-frame witness. C/worker-reconnect.ts:143–187 and C/worker-restart.ts:106–182 need historical evidence on a fresh connection.
- C/crew-registry-capacity.ts:117–132 treats a second local session as competition even if it is a child. C/worker-restart.ts:106–110 rejects children in the owned checkout. crew/managed-tick-picks.ts:129 omits local execution reservations in the preview. C/worker-start.ts:50–52 compensates only on recheck.

## Reuse

- Keep crew/machine.ts:4–13, crew/worker-authority.ts:137–214 and crew/reservations.ts:101–118 as the accounting and leased reservation path. Never relax launch/interactive.ts:154–164 checkout exclusion or ignore explicit jobs.
- Reuse runtime/capabilities.ts:3–13 outcomes, C/probe.ts:39–50 versions, effective root settings seen in tests/fixtures/codex-resource-execution/controller.ts.txt:51–58 and existing independent delegation evidence. Discovery alone cannot prove support. CLI exec evidence from 2m is specific to that launcher. C/probe-rpc.ts:117–120 records transport acceptance.

## Testing estimate

Start in tests/crew-worker-admission.test.ts:26–68. Put three direct controller children on the main checkout and five foreign execution jobs in the registry, expect a confirmed sixth dispatch. The current registry rejects the extra sessions. Use bun test ./skills/spec/tools/tests/crew-worker-admission.test.ts. Also exercise the seventh refusal and a smaller cap. Tests/crew-capacity.test.ts:69–104 currently omits helpers.

Tests/crew-worker-lifecycle-fixture.ts:41–50 enters below the installed boundary. Use recorded native inputs and the real composition. Exercise a dropped reply through tests/crew-worker-dispatch.test.ts:37–143. Use the existing crew-tick.git.test.ts:31 registration for local Git. Exclude separate installed labs from Git selection. Keep the unfiltered fast tier. Avoid growing C/crew-entry-control.ts (339 lines), C/worker-reconnect.ts (245), C/crew-worker.ts (234) or the oversized Git harness. Split capability validation from dispatch I/O.
