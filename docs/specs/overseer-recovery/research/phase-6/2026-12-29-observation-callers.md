# Phase 6 caller checks

| Removed path | Surviving owner | Observed failure |
| --- | --- | --- |
| Launch setup under a read or a lost launch | `workerObserver` checks identity. `settleLaunch` handles an existing reservation. `crewLauncher` supplies placement to an actual start. | Preview and status reached a throwing placement getter. The launch tests keep the uncertain worker without sending twice. |
| Sender through record reads, PR ancestry or crew setup | `recordReaderOf`, `gitAncestry`, `openCrews` and the separate write adapters | `observation.test.ts` follows imports from the actual readers. A directed read also checks that refresh disables settlement and sender wakeup. |
| Second plan read and full document expansion | `observePlans` shares the record and board. `documentsAt` consults published settings before selecting phase files. | A second answer can disagree. Named reads used to load frozen prose. The tests retain incoming waits and same-file references and then read the complete cache. |
| Projection without review evidence | `projectedStates` uses the observed review. The board still decides whether review comes first. | Before review, show waited and preview offered phase 1. Both now wait, both offer 1 after review and a new decision stays visible. Two predictions agree with the ordinary tick. |
| Fixed argument offset in the write guard | `direction` parses both overseer forms for the guard and command. | The current spelling entered migration. Both forms now inspect safely. Codex still refuses a helper applying the change. |
| Measurement on an old crew read | `judgeWorkers` asks for liveness. Only migration supplies end measurement. | The old-file caller read HEAD in the ended worker’s checkout. It now leaves HEAD and the files alone and still diagnoses the older installation. |

## Entry observations

In an isolated Bun process, replaced the four native host factories with counters and imported the shared dispatch module. At the assigned base the module path through worker-hosts constructed all four. With on-demand hosts the import constructed zero. Reading Codex twice constructed one host and returned the same instance. The registry still supplies usage, and Codex still checks identity and any supplied package revision. This measures construction only.

## Shared branch reconciliation

Phase 3 arrived during the work. Its revision authority checks conflicting pending saves without draining the queue, including on apply. Kept that rule and its revision-review tests. The shared release path still forces a fresh observation after release and still checks displaced work. Only preview uses captured pending evidence for a prediction. The execution path checks current publication before acting.

## Recovery on de54cbae

The first direct graph check reached worker-ports and launch through start identity. The projected plan also reached launch/request through default host setup. Both readers now pass full traversal. The common identity projection lives in crew/worker-identity.ts. The tick entry supplies the launch type and the observation entry takes a reader.

The local crew board opened Codex sessions before the display layer could skip them. Its caller test now supplies a throwing host getter and compares the result with the ordinary local board. The import probe above was repeated in recovery. The simulator caught an inverted launch owner check and the restored version passed verification.

The named session fixture requested five blobs before narrowing and four after. The warm named read requested none and a full read still returned the frozen phase. The preview and tick comparison is in tests/crew-overview.test.ts.

The five separate crew-plan-repair cases failed individually on this branch and on de54cbae. They cover a deployed check, correction before start, a design approval, a mixed external range and setup commit protection. The fixtures pass refusal text to JSON parsing. The two-host revision tests passed. No live provider was contacted for these tests.
