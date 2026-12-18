# Phase 2 launch and recovery recon

Paths below are relative to skills/spec/tools.

## Seam
- Both ordinary hosts dispatch via runtime/legacy-writer.ts:81–90. commands/phase/set.ts:9–42 owns parsed flags and commands/phase/context.ts:32–35 resolves the spec. workspaces/coordination.ts:53–80 checks opposite markers in both directions. crew/pickup-scope.ts:21–46 recognizes only pickup and launch.
- crew/reservation-transaction.ts:73–116 takes scope from request or bound row. crew/reservations.ts:126–155 drops it on deletion. commands/crew/readiness.ts:138 and tick-refill.ts:76–98 share selection. launch.ts:14–23 bypasses it.
- commands/crew/launch-session.ts:52–101 binds before writing a brief. crew/background-admission.ts:87–113 already treats bind as possible dispatch. runtime/codex/native-crew.ts:189–209 loses the thread on error. crew/ordinary-picks.ts:43–58 repairs a missing run entry.

## Reuse
Use crew/pick.ts:28–63, tick-ports.ts:49–60, worker-progress.ts:19–38, existing run and reservation comparisons. Follow workspaces/coordination.ts:119–156 for conditional marker removal. Keep managed paths separate.

## First failure and gaps
Extend tests/crew-pickup.test.ts:54–97 with a real phase set call held open around the writer, expect successful independent admission before release, then reverse the barrier and check competing targets. Run bun test crew-pickup.test.ts. Reuse fastCrewDeps and promise barriers. Add abrupt launcher loss with the actual marker, identity changes and lost response through the native RPC fixture. Existing receipt and slot coverage in crew-ordinary-holds.test.ts:14–54 and crew-host.test.ts:117–146 cannot see those failures. Extract preparation from launchSession and keep recovery outside coordination (233 lines) and native-crew (227).
