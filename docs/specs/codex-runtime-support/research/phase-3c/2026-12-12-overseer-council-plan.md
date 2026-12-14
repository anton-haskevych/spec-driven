# Phase 3c — Council on the Codex overseer plan (2026-12-12)

Scope covers scheduling, host boundaries and the first installed one-spec crew. Three Codex reviewers independently examined the plan against the private integration source at `b59bd06a`. This review changes the spec only.

- **Architecture reviewer** assessed clean layering, maintainability and coupling between selection, placement and delivery.
- **Workflow engineer** checked dependency semantics, one owner per phase, handoff and the order of work.
- **Reliability architect** inspected authority, failure recovery, test isolation and indirect Claude calls.

Inputs included [design](../../design.md), [contracts](../../technical.md), the open phases, [installed worker findings](../phase-3b/2026-12-12-installed-worker.md) and source under `skills/spec/tools/`.

## Verdicts

| Question | Architecture | Workflow | Reliability |
|---|---|---|---|
| What can start together? | Keep delivery separate from target choice. | Start five independent phases and reserve the next slot for 3c. | Develop reservations and recovery against existing ports. |
| What must work together? | Reuse one scheduler and inject host operations. | Connect actual registration, handoff, selection and placement for one spec. | Verify one owned turn, restart and refill before scaling. |
| What could falsely look complete? | A Codex entry that still invokes Claude. | A ready phase or a file-backed controller mistaken for a joined crew. | A two-worker display mistaken for authority to launch or release. |

## Adopted

| Plan change | Verified reason |
|---|---|
| Declare each implementation dependency explicitly and make 6 wait on all eight phases | `ready/ready-set.ts` checks predecessor completion, prefers work in progress and defaults undeclared phases to earlier rows. |
| Split target selection from delivery at the existing command boundary | `launch/continuation-entry.ts` uses Claude environment data and directly calls a Codex receiver. `launch/routing.ts` already restricts the numbered path to execute targets. |
| Give 3b capacity and control, and 3c scheduling | `crew/managed-tick.ts` already accepts injected ports. `runtime/codex/crew-registry-capacity.ts` limits mutation to one local execute reservation. The pending observer patch expands status only. |
| Check source participation before native calls | Both the roster and the writer installation reader can call Claude. The [technical contract](../../technical.md#source-participation-before-native-calls) preserves unavailable sources and mixed-project holds. |

## Alternatives declined

- Waiting for all planning and review work before developing execution routes would delay the existing-spec workflow. Require actual 4a and 4b results for their respective routes.
- Removing the paired writer requirement or returning an empty roster would lose ownership evidence. Retain pending acceptance when an isolated trial cannot prove authority.
- A second scheduler or a second copy of crew policy would drift from the existing behavior. Extend the current scheduler and test the native boundaries.
