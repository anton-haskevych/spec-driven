# Where parallel work stalled

December 27, 2026. Read-only review of the two host histories, local Git objects, the board hub and shared implementation at `e9afbf785` (2.118.2). Examples are anonymized. Older incidents span releases. The counts describe this investigation only.

## Direct blockers

- **Shared main.** Both hosts reported unrelated unpublished commits outside the spec roots. One request for three documents was refused locally. The remote did not reject that request. In `publish/save.ts`, initial synchronization and the outgoing range concern the branch. In `publish/snapshot.ts`, the name labels a snapshot while selection covers all changed spec documents. Close and conflict resolution also examine the branch.
- **Worktree cost.** In one worktree named in a timeout, a Git trace of the spec-root status checked 29,668 tracked files and visited 4,581 directories. Reading a single existing spec there checked 89 files and visited 18 directories. These counts vary by plan. In `workspaces/scan.ts` the shared deadline can expire before a queued read starts. The name in an error alone cannot identify a slow folder.
- **Overlap.** Two synthetic cold scans of 68 divergent worktrees through the installed scanner dispatched 408 runner calls with 16 in flight. A separate host sample captured 13 matching status processes at once. It cannot identify every parent command. The board has scan memory, while named join goes through `allTreeChanges`.
- **Empty cleanup.** Running the installed `planTidy` decision on 132 cached plans with board banners produced no edits for 105. This is a snapshot of plans, not a count of prior cleanup calls. Holder discovery currently comes first.
- **Competing updates.** On December 26, a handoff took 139 seconds inside the process. Two local writers prepared updates against the same remote tip for different plans. The second proposal for the losing plan contained the identical document tree. The command printed both failure and success. The original Git reply was unavailable. Separate controlled inputs reproduced different classification of two server-side races by `publish/save-send.ts` and `core/remote-push.ts`. Network time, hooks, system load and cleanup could each contribute to elapsed time.
- **Volume.** One bulk operation produced 66 separate status commits over about 17 minutes. This motivates including field writers in destination coordination. It does not establish a need for a general batching service.

## Separate findings

Automatic board migration recorded 16 errors comparing an old branch with no accessible merge base and four scan timeouts among 20 retained notices. This concerns migration of older plans. A separate set of valid committed JPEGs lacked the metadata expected by the current detector. Neither issue justifies weakening content or ownership checks. Large document reads, cache ordering and worker freshness deserve separate attention if those paths remain slow or incorrect.

## What counts as progress

Use the existing caller fixtures. Assert what left the machine, which queries were avoided, how many writes were attempted and what the next session can safely do. The immediate goal is one successful request under normal local contention. Background completion alone cannot disguise retries or lost work.
