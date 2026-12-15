# Phase 6 execution map · December 14

Source at `c0d69da8`, installed 2.91.0. Paths below are relative to `skills/spec/tools/` unless qualified. [Observed failure](../../in-flight/phase-6.md#december-14-desktop-crew-failure) · [Acceptance case](../../phases/phase-6-compatibility-gates.md#start-an-existing-spec-from-desktop-or-cli) · [Release checks](../../pr-opening.md#installed-acceptance-by-group)

## 1. Prove the initiating session

- Trace the alias and main request through `codex.ts:19–31`, `runtime/codex/ordinary-crew.ts:31–45,89–150` and `runtime/codex/native-crew.ts:107–124`. The initial overseer lookup refreshes the host before scheduling. The error conflates missing ID, child session, wrong checkout and inactive state.
- Compare an active Desktop chat and CLI session with the configured daemon on the same installation. Establish which supported source can attest the current session and how to reconnect to its workers. The daemon's loaded list alone missed both Desktop chats. Neither a matching path nor stored history demonstrates a live owner.
- `runtime/codex/scan.ts:14–44` is shared. Crew refresh calls it directly. Other entries use `runtime/codex/probe.ts:53–71` and `entry.ts:125–135`. Changing only the probe misses the failing caller. Keep runtime, source and ID together through refresh, worker launch, close and recovery. Check the shortened crew ID in `runtime/crew-host.ts:45–49` and absent-owner handling in `crew/overseer.ts:12–20`.
- Extend `tests/crew-native-host.test.ts:27–78` and the packaged scenario below. Cover an omitted active controller, a second session in the same directory, a conflicting source and a returning owner. Reuse the existing wrong-directory and incomplete-page checks in `tests/runtime-codex-probe.test.ts:123–150`. No ownership change or new worker on uncertain evidence.

## 2. Bring an existing plan onto the board

- Reconcile `skills/spec/native-entry.md:72–83` and `skills/spec/oversee-crew.md:279–312` with the named flow. The controller currently cannot invoke worker-only `join` in `runtime/codex/ordinary-crew.ts:27–45,72–73`. Keep an overseer lookup read-only. Check runner, other controllers and board-wide assignments before writes (`commands/crew/overseer.ts:25–57,74–90`). Scope any join to the requested spec.
- Reuse `plan/board-base.ts:12–22`, `commands/join.ts:56–102,113–159` and `plan/join.ts:57–95`. Read policy and the plan from the published default, compare changed worktree copies and retain disagreements. The board write and default-branch banner land separately. Test retry between them, disabled recording and a competing edit. Read back the actual plan before lane decisions. Preserve the existing joined case.

## 3. Establish the right branch before launch

- `crew/spec-branch-start.ts:27–82` rejects every old matching branch on first start, then skips those checks once mode is recorded. In `commands/crew/spec-branch.ts:25–43` the mode write precedes the branch cut. Failed and competing cuts can return success. Verify the destination against the recorded base before writing a running state or dispatching. Cover interrupted creation, a competing tip and a moving default branch.
- Use the prior squash merge and worktree from the example. `plan/pr-sync.ts:43–75` distinguishes old PRs using the cut point and time. A historical merge cannot establish that every local commit is shipped. Inspect `trees/find.ts:28–66`, `trees/acquire.ts:27–38`, `trees/place.ts:65–83` and `pr/groups.ts:61–79` together. The default branch for the spec also feeds lane creation and the final PR. Check uncommitted work even when no session is visible.
- Retain reservation before placement in `commands/crew/launch-session.ts:44–94` and ancestry checks in `publish/merge-back.ts:25–58`. Verify one worker on current group B, no replay of shipped A, no clobbering a stale tree and no duplicate on retry. Exercise the combined path beyond `tests/crew-spec-branch-start.test.ts:51–99`.

## 4. Follow the worker through delivery and interruption

- Follow `commands/crew/wait.ts:26–45`, `commands/crew/tick-ports.ts:22–42` and `commands/crew/tick.ts:96–159,235–265`. Exercise a pause, a parked lane, concurrent capacity and a lost dispatch reply. Reconcile the reservation, original turn and launched list before replacing anyone. Verify native recovery guidance for blocked workers in `crew/tick-step.ts:26–37`.
- Check `crew/close-out-run.ts:32–62`, `crew/lane-close-out.ts:28–58`, `crew/background-admission.ts:102–137` and `runtime/codex/native-crew.ts:69–104,156–172`. Require handoff, merge-back, archive and release evidence before refill. Check that the successor receives the effective note once.
- Interrupt after the final lane closes and before the PR worker starts. `crew/tick-step.ts:49–54` reports the final PR at close. The next tick can see no launches and no open phases (`commands/crew/tick.ts:96–115,179–180`). Verify that recovery still handles the intended PR exactly once and honors a review hold. This is a risk found in code, pending reproduction.

## 5. Verify the installed workflow

- Start with `tests/crew-overseer-command.git.test.ts:94` and `tests/crew-ordinary-git.ts:20–86,145–168`. The existing serial and parallel cases use real local Git, a prejoined plan, a simulated daemon with a visible controller and a simulated GitHub CLI. They immediately launch the PR worker on the serial path. Extend this coverage where the outcome differs. Keep live install evidence separate.
- Check aliases and package contents in `runtime/codex/invocation.ts:6–39` and `runtime/codex/candidate.ts:63–113`. Reuse `tests/workflow-parity.test.ts:30–88,108–162` and `tests/codex-candidate.test.ts:19–103`. Verify actual edit feedback in ordinary workers. The pilot binds hook scope at `runtime/codex/entry.ts:242`, while ordinary crew dispatch runs at `runtime/codex/ordinary-crew.ts:148`. Compare `hooks/codex.ts:33–74` and `tests/codex-hooks.test.ts:61–158`.
- Recheck upgrade, hook trust, pending work, rollback and reinstall against `runtime/codex/installation.ts:130–135`, `runtime/writer-contract.ts:168–186` and `tests/writer-pair.test.ts:120–212`. Follow [all twelve confirmation cases](../../workflow-parity.md#confirmation-parity), [both hosts and the release inventory](../../pr-opening.md#installed-acceptance-by-group). Keep unobserved effects and unavailable host checks open.

## Baseline before implementation

On Bun 1.4.4 the focused run of `crew-overseer-command.git.test.ts`, `crew-spec-branch-start.test.ts` and `crew-native-host.test.ts` passed 21 tests, including current refusals for files and prior branches. Replace obsolete refusal expectations as the supported behavior changes. Keep cases that protect unknown owners and conflicting work. `runtime/codex/entry.ts` (253 lines) and `tests/join-command.git.test.ts` (271) already exceed the 250-line guideline. Prefer the actual crew caller and existing focused fixtures.
