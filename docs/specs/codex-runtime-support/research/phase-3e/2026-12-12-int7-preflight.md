## Findings that change the plan

1. The phase file list alone misses dispatch. runtime/codex/worker-lifecycle.ts:29–54, crew-worker.ts:137–144 and probe-rpc.ts:97–108 distinguish invocation, transport acceptance and reply. Record a successful challenge separately from the frame accepted by the transport. Do not infer a dispatch from acknowledgement reads.
2. worker-restart.ts:29–66 needs a pinned owned receipt. Recover the exact partial row through lifecycle first, under existing confirmation, live identity and inventory checks. Exclude trial, publication, delivery and control in recovery per incoming worker-reconnect.ts:240–241.
3. crew/managed-tick.ts:177–181 checks a handle even when crew/worker-reconcile.ts:81–83 keeps that handle on supersession. Require current ownership. Native request identity needs its own controlled evidence per tests/fixtures/codex-lifecycle/observed.json:152–161.
4. tests/real-git/fast-tier.ts:8–20 only detects Git. Verify recording paths independently. No filter changes. worker-start.ts 245, incoming worker-reconnect.ts 247 and worker-observe.ts 248. Factor qualification and record logic out. Avoid extending oversized crew-worker.ts and tests/crew-managed-world.test.ts (489), crew-worker-restart.test.ts (281).

Owner review after recon, paths relative to skills/spec/tools. House Result, typed ports and immutable files override exception and repository generalizations.

## Clean Code

| Rule | Verdict | Consequence |
|---|---|---|
| Intention and distinctions | Bites | worker-start.ts:173 name qualification separately from dispatch |
| Small functions, levels and arguments | Bites | worker-restart.ts:103 extract partial read before observation |
| Commands and queries, flags | Bites | worker-lifecycle.ts:12 distinct recovery step without control |
| Comments | Bites | probe-rpc.ts:106 explain transport timing only |
| Objects and structure | Bites | worker-reconnect.ts:35 keep WorkerDispatch a plain value |
| Errors, null and special cases | Bites | worker-restart.ts:101 return restartHold |
| Boundaries | Bites | probe-rpc.ts:106 controlled send witness |
| TDD and FIRST | Bites | tests/crew-worker-admission.test.ts:26 fresh scoped fixture |
| Classes | Inert | |
| Simple design | Bites | crew/reservations.ts:151 reuse CAS |

## Clean Architecture

| Rule | Verdict | Consequence |
|---|---|---|
| Dependency rule | Bites | crew/managed-check.ts:64 no RPC import |
| Circles | Bites | worker-lifecycle.ts:56 composes adapter, crew owns policy |
| Plain data | Bites | worker-ownership.ts:24 keep handle |
| Humble object | Bites | probe-rpc.ts:106 single observation hook |
| Policy and detail | Bites | worker-authority.ts:217 retains authority |
| REP CCP CRP | Bites | worker-start.ts:173 share qualification with recovery |
| ADP SDP SAP | Bites | worker-reconnect.ts:17 type imports only for start |
| Screaming architecture | Bites | worker-restart.ts:103 named worker dispatch module |
| Tests outside | Bites | tests/crew-worker-lifecycle-fixture.ts:50 typed ports |

## SOLID

| Rule | Verdict | Consequence |
|---|---|---|
| SRP | Bites | probe-rpc.ts:106 transport witnesses bytes, lifecycle owns reservation evidence |
| OCP | Bites | crew/worker-control.ts:11 keep other hosts independent |
| LSP | Bites | worker-start-native.ts:18 absent witness cannot prove send |
| ISP | Bites | worker-restart.ts:93 observation only |
| DIP | Bites | crew/worker-control.ts:11 reuse observer |

## DDD

| Rule | Verdict | Consequence |
|---|---|---|
| Language | Bites | worker-start.ts:188 partial root differs from turn |
| Entity and value | Bites | worker-ownership.ts:79 compare full handle |
| Invariants | Bites | crew/reservations.ts:151 fence adoption |
| Aggregate | Bites | reservations-document.ts:48 retain unique row |
| Cross aggregate | Inert | |
| Repository | Bites | atomic-file.ts:10 exclusive evidence beside confirmation |
| Factory | Bites | tests/crew-delegation-fixture.ts:10 reuse challenge |
| Domain service | Bites | managed-worker-question.ts:91 keep decisionFor |
| Events | Inert | |
| Shared kernel | Bites | worker-reconcile.ts:75 common supersession |
| Translation | Bites | worker-observe.ts:85 adapter handles flags |
| Wire | Bites | probe-rpc.ts:106 exact outbound payload |
| Specification | Inert | |
| Pure assertions | Bites | worker-start.ts:173 pure qualification predicate |

## Amendments

1. Merge the verified tip once with both parents. In worker-lifecycle wrap observeDelegation and the actual start transport. Persist immutable, separately bound qualification and post-send evidence via worker-dispatch.ts. Pin marker, controller, partial session, generation and reservation file identity. Reuse validation. Fail closed on change or ambiguity.
2. Add a lifecycle recovery step used by restart. Require exact current confirmation and live worker before adoption and record the ordinary start receipt afterward. No trial or replay. Exercise same-process loss and fresh restart independently.
3. Route approval/input to the held handle via a controlled pending request port, requiring unique stable request identity and fresh turn. Exercise shared managedCheck and checkWorkerAnswer on later activity. No answer or approval submission.

## Defaults applied

Hold incomplete evidence. Retain normal owned and receipt-only paths. Dedicated tests, no new dependencies. No scope for ledger edits or adjacent phases.

## Forks for you

None.
