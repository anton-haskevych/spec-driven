# Delayed handoff recon

Paths start at skills/spec/tools on 38083a6.

## The seam

- commands/crew/ship-crew.ts:26–39 checks ownership. continue.ts:86–121 loses the publication cause and can record a merge before checking eligibility. Lines 125–180 verify ancestry and push with leases.
- commands/crew/advance-release.ts:49–53,101–118 loses a numbered merge on save failure and drops possible writes on a hold. tick-release.ts:29–36 and crew-board.ts:92–134 decide from the old world. tick-ports.ts:19–24 ignores refresh failure.
- crew/worker-progress.ts:14–24 exempts every held row. close/board.ts:26–50 selects a display row. record/next-group.ts:50–85,107–119 also holds unknown commands and dependent changes.
- At skills/spec, native-entry.md:20 stops on refusal while references/crew/one-spec.md:28,69 delegates corrections. oversee-crew.md:130 can pause everyone for one worker.

## Reuse

Use affectsSpec, record/replay.ts:9, sync/sender-ports.ts:40–45, plan/push-hold.ts:12 and record/changes-here.ts:95–107 for attribution, replay and a bounded wait. Check published task evidence using plan/read-plans.ts:82–88 and plan/ops/tick.ts:67–95. Keep plan/ops/continue-branch.ts:21–35 and plan/ops/spec-branch.ts:39–67 as the atomic layout decision.

## Testing estimate

Run `bun test ./skills/spec/tools/tests/release-requested.git.test.ts -t "asked while"` retaining the predecessor, failing board writes and branch lookup after the numbered merge. Expect no successor success or launch. Inject a failed second world read after partial publication. Extend tests/release-contents.git.test.ts:278–300 with a real queued tick and controlled sender before the existing lost reply at 336–354. Bypass the automatic flush in tests/release-crew.ts:95–108. Keep both runners isolated. Split the 387-line fixture before growth. Keep crew-board.ts (246 lines) thin. Extract publication decisions from I/O. Replay the delayed request separately with a fresh observer.
