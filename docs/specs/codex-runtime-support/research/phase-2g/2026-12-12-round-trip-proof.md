# 2g private round trip proof · 2026-12-12

Rank 20/36, group O. Codex session-888c456c on feat/r01a26bec-2g from 5f8331b065f229b09581c75c26488b551f20a520. All 183 plan files matched the INT1 manifest and remain unchanged. Two recon delegates and three independent council reviewers completed. See the adjacent [recon](2026-12-12-round-trip-recon.md), [preflight](2026-12-12-round-trip-preflight.md) and [council](2026-12-12-round-trip-council-plan.md).

## Evidence

The original standalone reproduction ran against a new file-only bare origin with synthetic participants. After a real record push and discarded acknowledgement, the plan was gone, its stamp remained and the stale retry refused. The failing assertion expected writable files and got “the board plan for alpha is unavailable”. This remains the correct hold until recovery is authorized.

The final tests use the existing dedicated join-tidy.git.test.ts registration. A fresh origin per case and Git-only sync and async recording runners exercise managedJoin, managedTidy, joinTree, runBoardAction, managedBoard and recoverUnjoin. No default discovery, real installations, public entry or production data.

- A reviewed feature-branch import refused changed local work, then recorded the exact checked task with branch evidence and actor. An old confirmation could not replay it.
- The file plan kept its completed phase, evidence and dependency. A registered edit took v1 to v2. An export pinned to v1 refused. The current snapshot was exported, committed and published on the disposable default branch with its banner. The caller ended its registration first. The standalone guard reconstructed the approved files from the original view.
- Losing the removal reply required one cleanup push for only the temporary stamp. Losing the stamp-end reply required zero pushes. Both left the original card and source blob IDs intact. The two sole-parent transitions together removed exactly the selected plan. Only progress.md changed locally. The checked work, evidence and v2 edit survived and file authority returned.
- Denied recovery, changed version or SHA, local prose, index-only changes and a late edit during stamp cleanup stayed protected. Unit tests also cover mismatched stamp identity, future timestamps, unsupported layout, existing sessions and replacement scratch collisions.

## Checks

- Bun 1.4.4, frozen offline dependencies with install scripts disabled. Typecheck passed.
- Nine focused files through the fast driver passed 72 tests and 252 assertions. The isolated Git selection passed all four managed join round trip cases. Run only that selection with an empty inherited environment, local PATH, private HOME and TMPDIR, global Git config /dev/null, system config disabled, file-only protocol and Git ceiling at TMPDIR.
- The unchanged fast tier passed 4,418 tests across 526 files, 19,374 assertions and zero failures. Its Git tripwire was armed and silent.
- Rechecked G repair 850ef0a743bcb8efa7173e70f2c81b438aa81322, the 11 release paths and the INT1 evidence hashes, merge object union and final path set against 032416c5306d688ceab7b56c54ea761f914878d6. The readiness preload, absolute-path argument stub, filters and tripwire were unchanged. Static import tracing found no path from either changed production module or the new fast test to the capacity registry reader, writer host, writer pair, installation reader or real Git test helper. Runtime selection in the import fixture uses only supplied test values.

## Handoff

The private recovery call requires a fresh approval of the original export scope, writer, generation, origin, version, exact removal and any already-landed cleanup, with the standalone published snapshot guard. Retain or reconstruct these pins from verified evidence. Missing evidence, changed history or changed local files require reconciliation. No new automatic retry. The workspace lease covers cooperating writers. The command makes the final decision and delegates the guarded file replacement to the phase writer.

The serialized owner should verify the commit and update both 2g tasks and progress. Entry wiring must retain the original approved scope and use current live evidence for recovery. A pending stamp must never be inferred from an absent plan alone. Existing standalone unjoin still requires exact reconstruction, so attributed branch ticks with board-only metadata remain joined. Installed two-host acceptance, the full pre-PR checks and the rest of group O remain pending. No shared activation, publication or release authority.
