# Phase 10 caller trace

Paths start at skills/spec/tools at 3573a95a. Used export and caller searches because the ast-grep CLI was absent.

* record/write.ts:36 → core/land-on-ref.ts:43 → record/ref.ts:47 → core/remote-push.ts:31. The first regression will feed a remote hook refusal through the record adapter into the writer. Every bang currently causes five attempts and the caller loses the rule. tests/land-on-ref.test.ts:65 covers the limit without checking the last sleep.
* sync/sender.ts:29 → sync/send.ts:37,78 repeats the race policy on batches. tests/unsent-changes.test.ts:73 already checks lost markers. Keep the per-change commits and the sender's pacing for new work.
* crew/actions/launch.ts:87 → crew/actions/start-session.ts:8 → crew/rules/start-fate.ts:15. The gate saves the uncertain row in core/run-action.ts:41. Check callers in rotation and started-chat before changing the vocabulary.
* crew/actions/deliver-cloud.ts:50 → crew/deliver-lane.ts:18 → plan/lane-delivery.ts:31 → publish/merge-back.ts:49. The second save after document publication still uses the original lane head as lease. tests/simulator/late-push.test.ts:30 checks a lost reply without advancing the destination.
