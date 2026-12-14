# Rank 43 · lane merge-back recon

Two independent read-only Codex explorers covered the caller and fixtures at 97137c85. Paths below start in skills/spec/tools.

## Request and effect

22e7ec7b handoff §3 lines 138–147 scopes send and release. 6e621674 lines 160–174 adds the lane retry and session end. The shared command at spec.ts:80 and commands/merge-back.ts:15–24 keeps pre-work merge local. At e23bce1e and here, runtime/codex/coordination-request.ts:186–215 accepts injected readers. Its unbound CLI at 246 cannot use the lane. lane-request.ts:161, lane-publication.ts:79 and release-decision.ts:55 each expect another turn. Retain the historical receipt checks.

## Reuse

Bind the native request, installed pair, absolute file origin, execute stamp and one mirrored claim through lane-request.ts:46–152. Rebind after moving HEAD per board-invocation.ts:69–95. Reuse publish/managed-lane.ts:142–163,203–245 for leased preparation, gates and reservation. managed-lane-git.ts:100 drops the push details. Recover before rebuilding via managed-lane-attempt.ts:32. After release the claim may be gone, so use the lane-release.ts:28 actor path and scoped-release.ts:16–49 cleanup with commands/release-check.ts:50–110.

## Testing estimate

In tests/publish-merge-back.git.test.ts:175–190 register a completed lane with one publish-lane request via reviewed-lane-fixture.ts:114. Expect verified close, exact parents, one leased send and release, no question. Run bun test publish-merge-back.git -t 'one lane request'. Current publication needs a separate preparation receipt. Remove reply history from this proof. Record every trusted step. Fault release through publication-transport.ts:14, since reviewed-lane-cases.ts:171,196 currently set the send switch. Use a competing real file-origin push for stale lease, never a policy denial. Split responsibilities around coordination-request.ts (249), publish/managed-lane.ts (247) and tests/managed-lane.ts (244). Isolate porcelain interpretation from Git I/O.
