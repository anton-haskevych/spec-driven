# Phase 3 code council on explicit delivery · 2026-12-12

Scope covers one private Codex execute delivery across an asynchronous terminal open, durable ticket and verified receipt.

- reliability reviewed race ordering, failure recovery and long-term maintainability.
- boundaries reviewed proper layers, shared policy, dependency smells and clean architecture.
- test_contract reviewed clean code, recording doubles and observable assertions.

Three independent concurrent read-only Codex reviews. Inputs were the phase entry, adjacent recon and preflight notes and their named sources. No reviewer ran tests or edited files.

## Verdicts

| Question | reliability | boundaries | test_contract |
|---|---|---|---|
| Verdict | Amend first | Adopt with amendments | Approve with test amendments |
| What hurts | Mutable request or workspace after connect | Unbound refresh and policy in RPC | Standalone retry currently uses numbered routing |
| What to change | Pin execute and workspace. Reinspect candidate | Separate workspace check and pin verified thread | Assert distinct counts, independent payload, fresh snapshot |
| Principal risk | Roster shows busy after idle read | Authorizing a different send | Writer coverage alone misses competitors |

## Adopted

| Amendment | Evidence and reason |
|---|---|
| Pin mode, workspace and thread ID per invocation. Check sender and exact reservation before the ticket. | interactive-port.ts:134–142 pins its own request. interactive-receiver.ts:106–123 still has access to mutable caller data. |
| Put verifyDeliveryWorkspace in launch/managed.ts, using writerSessionRefusal for coverage plus physical cwd and start checks, including missing starts and the exact fresh idle root. | runtime/writer-state.ts:62–82 with rollback false does not exclude peers. launch/terminal-reconcile.ts:58–67 checks start directories only at confirmation. |
| Refresh after thread/read and reinspect actual candidate assets before ticket. Keep the existing port lease and writer checks after the await. | managed-terminal.ts:37–44 checks file contents. Its :74 compares in-memory bindings only. |
| First red checks the additive standalone acknowledgement field. Retry that exact request before reconciliation for normal and lost replies. Count both start methods independently. | tests/interactive-receiver-cases.ts:98–115 currently exercises numbered replay only. |
| Add late peer via aliased start, busy and idle root cases with fresh snapshots. Independently check JSON and skill. Tamper with received content and demand no witness. | tests/continuation-fixture.ts:38–52 shares a snapshot. tests/terminal-proof-fixture.ts:13 copies the message. Both need independent assertions. |

## Not adopted, and why

No dissenting changes. Keep legacy dispatch, numbered choices, shared registration, guards and installed acceptance outside this private unit. No user forks.
