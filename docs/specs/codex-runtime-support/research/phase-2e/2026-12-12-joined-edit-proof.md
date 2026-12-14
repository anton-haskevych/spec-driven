# Phase 2e local joined edit proof, 2026-12-12

Rank 1/36, group O. Codex session-0e7953b2, branch feat/r01a26bec-2e at base 032416c5306d688ceab7b56c54ea761f914878d6. Private source evidence only. This checkout has no remote. See the adjacent [recon](2026-12-12-joined-edit-recon.md), [preflight](2026-12-12-joined-edit-preflight.md) and [council](2026-12-12-joined-edit-council-plan.md).

## What passed

The reconstructed fixture seeded current layout 4 and two phases with identical task text. The private board-action entry resolves the scoped edit via parseCoordinationRequest and resolveEdit. A required callback approves the exact operation, prior text, version, checkout and actor. The existing managedBoard writes it with the original generation and tip. Registration and end use that same existing command separately.

- Two distinct synthetic Codex sessions shared one checkout and Git author. The worker registered first. Registration of the overseer during approval changed only its path. The stale edit failed even though the plan was still v1.
- A nested edit substitution and a switch of both identity and environment to the peer failed. One exact approval changed task 1.1 from “Do the thing” to “Review the change”. The commit touched only the spec, phase 1 and worker stamp. Phase 2 was unchanged.
- Both reads saw v2 and the worker via planAuthorLine. The origin stamp matched its complete source, ID and host. A different edit against the original tip was refused before another approval. Ending the worker deleted only its path. The overseer's blob was unchanged and its next read retained the editor. The queue stayed empty, main stayed fixed and the checkout was clean.

| Final disposable run | SHA |
|---|---|
| Main | 263150e3500654cbaa98c3f83815dbe1e491d2df |
| Initial board | f33e1e433964173957b19e1bf5b7c1062b594295 |
| Approved edit | cd567215e9532fda477e283b1875400847065e67 |
| Caller end | 35ac47e71f2f5c1a0aa5bac187fe8d4674259f82 |

The disposable origin was removed in finally. These SHAs identify observations, not retained publication refs.

## Checks and isolation

- Bun 1.4.4, eight frozen packages from cache, scripts off. The first scoped target assertion failed against the refusing stub. A later wrong-author case showed the initial preview trusted the stored name. The final implementation checks the current Git author before prompting.
- `bun test ./skills/spec/tools/tests/board-action.test.ts` passed 12 tests with 46 assertions. `bun run typecheck` passed.
- One dedicated Git scenario passed twice in separate fresh fixtures, including once on the final source. The Git-only runner recorded zero unexpected executables. No installed readers, registry, crew or native session dispatch. From the checkout root the focused command was

```sh
e="$PWD/.git/phase-2e"
mkdir -p "$e"
env -i PATH="$PATH" TMPDIR="$e" HOME="$e" GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1 GIT_ALLOW_PROTOCOL=file GIT_CEILING_DIRECTORIES="$e" bun ./skills/spec/tools/tests/fixtures/board-action-proof.ts
```

- Verified gate repair 850ef0a743bcb8efa7173e70f2c81b438aa81322 as first parent and matched the 11 release paths against the controller delta. Reused the G audit and inspected the release code delta, readiness preload, allowed matcher boundary and new call paths. `bun run test:fast` passed 4,413 tests in 525 files with 19,352 assertions. Tripwire armed, zero leaks. Logs under .git/phase-2e in the worker clone.
- No full suite or installed checks. No shared dispatch, command changes, feature activation, publication or edits to the plan. The serialized owner can register boardActionChecks with seedBoardAction using a fresh disposable fixture in the existing real-Git suite. Keep approval bound to actual native evidence before any future host integration. Writer participation remains with 2j, notes with 2f. Group O remains unready.
