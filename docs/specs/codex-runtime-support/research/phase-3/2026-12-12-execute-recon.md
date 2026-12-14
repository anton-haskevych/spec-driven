# Phase 3 · rank 3/36 · Q · explicit execute recon

Private source at 032416c5306d688ceab7b56c54ea761f914878d6. The controller manifest matches all 176 files. The checklist starts 2e, 2f, 3 and marks 2d and 4d complete. Both phase tasks are open. No park in in-flight/phase-3.md. One phase-exec wave, independent read-only Codex reports delivery_recon and tests_recon, checked against source. Paths below relative to skills/spec/tools.

## Seam

- delivery_recon traced launch/interactive-request.ts:103–164 through launch/continuation-entry.ts:177 to runtime/codex/interactive-receiver.ts:103–157. The standalone wrapper collapses failures without IDs and loses acknowledgement on pending results. commands/launch.ts:27–58 already injects placement and runner for the legacy path. Keep legacy behavior and 3a routing untouched.
- launch/managed.ts:50–110 reads published and local plans under lease. trees/managed-state.ts:71–83,120–149 covers initial physical cwd and start directories, inventory and claims. launch/interactive.ts:87–165 pins phase, lane, source, assets and placement. launch/managed-terminal.ts:54–89 reserves before opening. runtime/codex/interactive-port.ts:93–119 opens and reads a fresh idle thread. launch/interactive-adapter.ts:28–41 rechecks writer and Git after opening. No second check for other sessions entering during open.
- runtime/codex/interactive-receiver.ts:123–146 persists an exact ticket before sending. Lost reply preserves a null turn. launch-witness.ts:50–103 and terminal-proof.ts:52–109 re-read the actual prompt, root, skill and loaded revision. launch/terminal-reconcile.ts:75–115 records one observed root. Acknowledgement confers no ownership.

## Reuse

tests_recon located tests/interactive-port-fixture.ts:5–35 recording calls, loss and interleaving, tests/continuation-fixture.ts:24–58 synthetic sessions, tests/terminal-proof-fixture.ts:9–42 mutable receipts. Keep JSON.stringify and separate skill input from runtime/codex/launch.ts:25–45. Use existing source-qualified identity, physical directory and writer coverage checks. No new dependency, controller, lifecycle or command. The historical installed report (research/phase-6/2026-12-12-installed-workflows.md:27–29,49) covers different assets.

## Testing estimate

First test in tests/interactive-receiver-cases.ts:42–51 via bun test ./skills/spec/tools/tests/crew-launch.git.test.ts -t 'interactive receiver' with fresh disposable local Git only. Expect standalone pending to carry acknowledged true while observed is absent. Current result omits it. Repeat with lost turn reply and false, reconcile and replay the explicit request. Exercise late occupancy using events.after. Inspect recorded input under quoted paths. Check wrong phase, cwd, installed revision and busy/unavailable rejection without ticket or brief. No new test registration.

The receiver (158 lines) and cases (169) have space. Existing continuationReceiver at :27–94 is oversized, so isolate new standalone cases. Test via injected ports, never through dispatch. The mixed Git file at :143–182 is shared and over cap. The fast tripwire excludes it. Use only filtered cases after auditing callbacks and setup. No live acceptance or proof of installed host behavior.
