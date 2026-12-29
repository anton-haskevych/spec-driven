# Phase 1: persona council on the plan (2026-12-28)

Scope: delayed handoff across sender, publication, requested release and supervision.
Council: architecture reviewer (whole use case, layers and maintainability), sender reviewer (ordering and domain rules), workflow reviewer (clean code, fixture quality and agent actions).
Inputs: phase 1, adjacent recon and preflight, sources at 38083a6. Opinions only.

## Verdicts

| Question | Architecture | Sender | Workflow |
| --- | --- | --- | --- |
| Ownership | Approve with settlement guard | Approve with conflict retention | Approve with cross-call evidence |
| First test | Keep predecessor through failed save | Check blocked selection after partial save | Preserve branch deletion and positive retry |

## Adopted

| Change | Why |
| --- | --- |
| Share the transition check. Compare the plan and PRs inside settlement too, leaving explicit release stop alone. | Architecture, plan/ops/release.ts:61–70 checks only ID. |
| Capture queued intents before reading origin, match by marker, recheck published evidence and displaced work. Validate release dependencies using sender replay without running sender effects. | Architecture and sender, record/read.ts:43–51 and record/next-group.ts:50–85. |
| Preserve conflicting same-session delivery via the sender's displacement path. Test through a separate retry. | Sender and workflow, plan/ops/tick.ts:74–79 and sync/send.ts:104–112. |
| Distinguish held and successful outcomes. Set needsRefresh before an attempted write, require fresh facts and current owner, retain the reason on refresh failure. | All, commands/crew/advance-release.ts:49–62 and tick-crew.ts:118. |
| Keep numbered lookup working, interrupt save and branch lookup, then prove recovery once. Exercise the real lane and sender separately. | All, tests/fake-github.ts:42–60 and tests/release-crew.ts:105–108. |
| Link one recovery table. Check replacements and uncertain destinations. Recheck direct continuation after short waits and requested release via foreground ticks. | Workflow, tests/cloud-wait.test.ts:68–86. |

## Not adopted, and why

- A second independent observation path for refresh. Use the existing world loader with a required refresh after writes, preserving the injected caller seam at commands/crew/tick-crew.ts:67–78.
