# Observation callers at f0bd5b72

Paths start in skills/spec/tools. The checkout lacks the ast-grep outline CLI, so I used exported declarations, callers and imports.

* commands/crew/preview-crew.ts:109 and show-crew.ts:52 call crew-workers.ts:57. A liveness query builds placement at :40 and looks up all clones at :67. started-chat.ts:16 and rotate.ts:92 also pay for the world just to ask about a process. cloud-ports.ts:60,90 repeats it for folders. Only tick-crew.ts:94 and launch-worker.ts:78 supply launch decisions.
* commands/plan.ts:37 reaches plan/revision/view.ts:66, reads main and all neighboring states, then proposed-readiness.ts:72 loads the entire board again. mainline/load.ts:105 expands every spec. Preserve whole and phase incoming waits, local-only peers, published evidence, claims and file overlap.
* dispatch.ts:143 calls bringUpToDate, and sync/keep-current.ts:140 can settle and send. Worker hosts are constructed on import in commands/crew/worker-hosts.ts:35. open-crews.ts:60 already short-circuits migrated clones. Preserve legacy inspection and writer protection.
* First test extends tests/crew-overview.test.ts:160 with a placement getter that rejects access. guardedPlace currently evaluates deps.place even for a query. Existing assertions only catch actual starts. tests/runtime-boundaries.test.ts:13 guards host imports in shared modules, not launcher construction by commands.
