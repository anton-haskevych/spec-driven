# Phase 3a persona council on the plan, 2026-12-12

Scope is fresh numbered routing and safe partial recovery at one injected delivery boundary.

- /root/layers, architecture maintainer, owns proper layers, clean architecture and long-term maintainability.
- /root/recovery, distributed delivery engineer, owns uncertainty, authority and duplicate prevention.
- /root/testdesign, contract test specialist, owns clean code, smells, isolation and test value.

Inputs were the phase entry, adjacent recon and preflight, launch sources, callers and tests. Three independent read-only Codex reviews launched together and finished before coding. No reviewer changes, tests or further delegation.

## Verdicts

| Question | Layers | Recovery | Test design |
|---|---|---|---|
| Verdict | Approve with amendments | Adopt with amendments | Amend before coding |
| What hurts? | Native graph leaking into policy | Bare failures mistaken for unsent | Two rows cannot prove recovery |
| What changes? | Narrow once, pin full installation and caller | A fresh single-use retry and copied receipts | Three rows, ignorant recorder, independent authority faults |
| Biggest risk | Concurrent retry | Missing reply without an id | Overlapping retries and mutable result data |

## Adopted

| Change | Reason verified in skills/spec/tools |
|---|---|
| Adapt old callers only at the boundary. Keep the injected path free of native environment and direct receiver types. | Layers. launch/interactive-request.ts:155–164 and interactive-hold.ts:238–247 still construct old dependencies. interactive-request-host.ts:26 has a type-only reverse edge. |
| Recheck currentPath, pinned original caller and complete installation including version and skill. Refresh original approval and only outstanding routes before sending, independent of adapter callbacks. | All. launch/continuation-entry.ts:73–98 and routing.ts:127–129 omit some of these pins. Preserve checks under the lease. |
| Keep acknowledged, uncertain, deferred and unsent distinct. Preserve actual ids only. Issue a single-use retry consumed before awaiting, with copied results and no promotion of deferred numbers. | Recovery and test design. runtime/codex/interactive-receiver.ts:128–147 can fail after sending. launch/interactive-request.ts:163 checks property presence. launch/numbered-pair-status.ts:26–36 clones state. |
| Red in tests/continuation-entry.test.ts via a local three-target extension retaining two by default. Select 2 1 3, remove acknowledged 2, throw on 1, rerank and race retries. Assert exact typed calls, evidence, unresolved 1 and no native or Git use. Follow with altered authority, explicit unsent, deferred, malformed and lost replies. | All. tests/continuation-entry-cases.ts:223–244 covers partial delivery without successful retry. tests/continuation-entry.test.ts:66–69 expects default row 3 to be invalid. |

## Not adopted, and why

The recon two-row first test could pass without any retry. Replace it as above. No reviewer amendment rejected. Do not change installed menu state or enable dispatch. Serialized owner must bind phase 3 at the two callers and verify the installed group R matrix. No user forks.
