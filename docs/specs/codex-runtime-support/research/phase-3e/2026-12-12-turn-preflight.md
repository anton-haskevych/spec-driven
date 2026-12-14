## Findings that change the plan

1. The phase does not say how to prove a send. worker-start.ts:188–208 leaves the same partial row after failed qualification and lost reply. No native search from that alone. Require a unique trusted record of the actual qualified dispatch, supplied by the recording caller and bound to the saved session and entire reservation. Caller persistence is outside this phase.
2. worker-reconnect.ts:38–67,106–122 recreates resume permission. Share one consumed permit for the whole operation. worker-observe.ts:193–205 returns attention without rechecking the latest turn. Always fence attention, including unchanged timestamps.
3. decode.ts:68–77 prioritizes mixed flags. Reject duplicate/conflicting flags at the worker adapter. crew/worker-reconcile.ts:84–86 must hold contradictory or stale attention, never turn status into an answer.
4. tests/codex-worker-reconnect.test.ts:66–83 is a required negative. Strengthen the first test to challenge the capture with a changed input, two user messages and a failed qualification. No competing writes, control or proof callbacks before ownership.

Owner preflight, 2026-12-12. Paths relative to skills/spec/tools. Read the phase entry, recon, seam and tests, outlined both packages. No nearer rules. House Result and injected ports win over exception-based boundary advice.

## Clean Code against reconnect

| Rule | Verdict | Consequence |
|---|---|---|
| Names and distinctions | Bites | worker-ownership.ts:24–34 distinguishes a partial session from a handle. Name qualified send evidence explicitly. |
| Functions and query separation | Violated, fix here | worker-reconnect.ts:70–162 split authority, follow and control into functions under 50 lines. |
| Comments | Bites | worker-reconnect.ts:104 retain archive rationale. |
| Objects and data | Bites | worker-ownership.ts:79–102 compare complete values. |
| Errors and Special Case | Bites | worker-reconnect.ts:36 return UNKNOWN on missing or rejected proof. |
| Boundary and learning tests | Bites | terminal-proof.ts:45–50 use exact text and selected skill including span rules. |
| TDD and FIRST | Bites | tests/codex-worker-reconnect-fixture.ts:9–58 record each method, deterministic stale reads. |
| Classes | Inert | |
| Simple design | Bites | worker-observe.ts:56–74 reuse scan. |

## Clean Architecture against reconnect

| Rule | Verdict | Consequence |
|---|---|---|
| Dependency rule | Bites | crew/worker-reconcile.ts:1–5 no native imports. |
| Circles | Bites | worker-ownership.ts:90 policy, reservations.ts:151 use case, worker-observe.ts:18 adapter, injected RPC outside. |
| Plain crossings | Bites | worker-reconcile.ts:14–31 preserve held worker value. |
| Humble edge | Bites | worker-reconnect.ts:28–34 no implicit provider. |
| Policy and detail | Bites | worker-authority.ts:217 use existing lease checks. |
| REP, CCP, CRP | Bites | worker-start-native.ts:9 borrow input shape only. |
| ADP, SDP, SAP | Bites | worker-control.ts:11–17 preserve inward port dependencies. |
| Screaming architecture | Bites | worker-observe.ts:193 keep wire validation here. |
| Outer tests | Bites | tests/crew-world-schedule-fixture.ts:97–110 exercise real scheduling on doubles. |

## SOLID against reconnect

| Rule | Verdict | Consequence |
|---|---|---|
| SRP | Bites | worker-observe.ts:93 owns native reads, worker-reconcile.ts:75 owns overseer decisions. |
| OCP | Bites | worker-reconnect.ts:28 optional recording evidence leaves existing callers unchanged. |
| LSP | Bites | worker-control.ts:11 observers must not control. |
| ISP | Bites | worker-start-native.ts:10–16 never expose launch requests in reconnect. |
| DIP | Bites | worker-reconnect.ts:28 depend on WorkerReads and ReadAuthority. |

## DDD against reconnect

| Rule | Verdict | Consequence |
|---|---|---|
| Language | Bites | worker-ownership.ts:31 keep outcome-unknown. |
| Entity and value | Bites | worker-ownership.ts:24 handle is a value, launch key alone insufficient. |
| Invariant owners | Bites | reservations-document.ts:48 checks collisions. |
| Aggregate | Bites | reservations.ts:137 exact saved row. |
| Cross-aggregate | Inert | |
| Repository | Bites | reservations.ts:151 recoverWorkerLaunch only. |
| Factory | Bites | tests/codex-worker-admission.test.ts:15 use scope digest. |
| Policy | Bites | worker-reconcile.ts:75 supersession wins. |
| Events | Inert | |
| Context and kernel | Bites | worker-authority.ts:217 shared authority. |
| Anti-corruption | Bites | decode.ts:68 flags are evidence only. |
| Wire language | Bites | worker-observe.ts:56 reject partial and looping pages. |
| Specification | Inert | |
| Pure assertions | Bites | worker-ownership.ts:86 sameWorker for exact binding. |

## Guard and testing deltas

tests/real-git-allowlist.test.ts:29–45,78–87 checks imports and tripwire. tests/real-git/scan.ts:14–37 omits type imports and dynamic effects. Neither proves host isolation. Reverified G receipts, guard paths, INT deltas, registryReader:130–166 injected capacity, writer-host.ts:59–63 recording preload and permitted fixed stub. Use existing linked check only via isolated registration. No shared test changes. Keep sources below 250 lines. No new service or real network fixture.

## Amendments

1. Add optional qualified dispatch evidence at WorkerReconnectPorts. Require a scoped execute, exact challenge plus actual sent input, exact installation and persisted identity. Reject missing, duplicate, unscoped, receipt and capability holds before adoption.
2. Identify only a sole candidate from the recorded session. Reverify named root, one complete turn and sole first user message under fresh authority before leased recovery. Recheck source, cancellation and generation. Reuse bounded scans and matchesMessage. Retain uncertainty on inaccessible history. Never launch, answer or control during recovery.
3. Recheck attention and current turn, reject ambiguous flags, keep supersession permanent and cap resume attempts. Carry the saved worker on held attention. Test exact caller, source, generation, capability, attention and later activity with recording ports.

## Defaults applied

A qualified dispatch must be independently recorded by the caller. No inference from text alone. Existing attention result carries the route. Installed decision delivery remains gated.

## Forks for you

None. Serialized owner retains shared wiring, ledger and progress.
