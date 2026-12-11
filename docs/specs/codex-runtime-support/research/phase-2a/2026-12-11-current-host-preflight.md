# Current host preflight

## Findings that change the plan

1. The configured endpoint needs the initialization reply as evidence. runtime/codex/probe-rpc.ts:24–35 currently accepts any object.
2. A copied-history ID can coexist with native child provenance. runtime/codex/decode.ts:25–37 must distinguish actual spawn evidence from unrelated forks.
3. The board-facing list filters trees at workspaces/list.ts:20–24. Check raw Git membership and revalidate after native I/O.
4. commands/context.ts:94, commands/phase/context.ts:27 and commands/ready.ts:38 can refresh origin through record/ref.ts:43–58. Existing joined writer refusal at plan/phase-writer.ts:55–60 does not prevent that read path.

## Clean Code

| Rule | Verdict | Consequence |
|---|---|---|
| Names, functions, comments | Bites | Keep endpoint validation outside scanLoaded. Name the bounds. |
| Objects and errors | Bites | Use Result in decode.ts per house rule over exceptions. |
| Boundaries and tests | Bites | Extend RPC fixtures before changing the decoder. |
| Classes | Inert | |
| Simple design | Bites | Keep inspectCandidate and a single scan. |

## Clean Architecture

| Rule | Verdict | Consequence |
|---|---|---|
| Direction, circles and plain data | Bites | Keep daemon values at probe.ts and validated SessionRef inside. |
| Humble edge and policy | Bites | Keep sockets out of entry.ts. |
| Cohesion, coupling and names | Bites | Reuse readLocalPlans, leave default readers alone. |
| Outer tests | Bites | Test actual packaged dispatch with disposable Git. |

## SOLID

| Rule | Verdict | Consequence |
|---|---|---|
| SRP | Bites | Host owns native evidence. Workflow owns pilot permissions. |
| OCP | Bites | Keep codexSessionReader independent of checkout guards. |
| LSP | Inert | |
| ISP and DIP | Bites | Keep ReadOnlyRpc and Runner narrow. |

## Domain model

| Rule | Verdict | Consequence |
|---|---|---|
| Language, values, identity | Bites | Require qualified source and ID at entry.ts. |
| Aggregates, repositories and events | Inert | |
| Factories and policies | Bites | Keep stored context and phase writer refusals. |
| Context, wire translation and assertions | Bites | Decode native spawn data at decode.ts. Leave isSessionDescendant pure. |

## Amendments

1. Check daemon version evidence, initialization, strict pagination, status and ancestry using existing adapters. Reject incomplete or inconsistent evidence.
2. Check all worktrees and recheck local target and claims before dispatch. Refuse shared writes, use local reads for the pilot. Preserve Claude dispatch.
3. Split the 238-line entry test fixture first. Existing copied CLI tests check main only. Exercise record refs and repeated operations directly.

## Defaults applied

Keep the explicit expected revision and original checkout. Use the executing module and normal native configuration. Keep actual installed pickup pending until the same changed assets run in two independent sessions.

## Forks for you

None for source development.
