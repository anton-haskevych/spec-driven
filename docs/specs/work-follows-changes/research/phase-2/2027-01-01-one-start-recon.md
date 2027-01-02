# Phase 2 recon: who starts a settle, what it reads, how it ends

Paths are relative to `skills/spec/tools/`. From two read-only explorers and a read of every file named here.

## The seam

- **One start.** `refresh` (`sync/keep-current.ts:143-151`) → `settleSoon` (`:122`) → `startLook` (`sync/look-soon.ts:79`) → `look-main.ts:23` → `Upkeep.settle` (`:153`), which takes the lease itself. Each caller whose `refresh` saw `prs_at` grow starts one, also when another process did the read.
- Long-lived callers: the page (`page/serve.ts:60`), the sender (`sync/sender-ports.ts:73`), crews (`crew/wait-shared.ts:90`), PR waits. Hooks never refresh.
- **What it reads.** Main's name and tip, the board at `record_tip`, `pulls.answer`, main's documents, claims and unsent changes (only which specs they name, `sync/publish-live.ts:14`), `release_checks`. Outside the hub: Git of this clone, GitHub, the taxonomy file.
- **`docs_tip` is a cache.** `documentsAt(git, main.tip)` (`sync/settle.ts:46`) always reads at `main_tip` and moves `docs_tip` there itself, and so does `look-main.ts:43` right after the refresh.
- Claims have no time column that moves without news. `claims_at` does.
- The settle's own write moves `record_tip` (`record/confirm-write.ts`).
- **How it ends.** `undefined` covers released, nothing to do, skipped specs and every failed write of `recordSeenPrs` (`:30-35`). "another observer or an unavailable release history" has five causes, one of them harmless: this read of the PRs was looked at already (`sync/release-observe.ts:57`). With several merges only the first reason survives (`sync/settle-live.ts:76,81`). More than ten merges are cut without a word (`release-observe.ts:44`). Nobody in production shows `release_problem`.
- A dead child of a blocked parent reads as alive until the parent's loop turns once (tried with Bun 1.5.0).

## Reuse

`takeSendingWhenLeft` and `keepsSending` (`record/sending-turn.ts`), `handOn` (`hub/lease.ts`), `digest`, `prObservedOfRow`, `claimsIn` and `unsentIn` (both take the open database), `mergeTimes` (`pr/seen-pulls.ts`), `originPorts` and `fakeOrigin`, `manyMerges`.

## Testing

- First test: 8 sessions on one hub wait for one read, with an injected start that counts. `bun test ./skills/spec/tools/tests/settle-start.test.ts`. Expected to fail with 8 starts instead of 1. No fixture is missing.
- `settle-live.test.ts` and `board-round.ts` call `upkeep.settle()` and need a turn first. `live-policy.test.ts:43` tests the lease that moves out.
- Near 250 lines: `hub/change.ts` 260, `hub/schema.ts` 242, `keep-current.ts` 218.
- No test lists all tables. `runtime-boundaries.test.ts` has rows for what a store may load, and that is the row the phase means.
