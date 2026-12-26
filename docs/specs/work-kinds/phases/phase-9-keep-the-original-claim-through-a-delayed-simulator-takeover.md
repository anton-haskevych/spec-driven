---
needs: []
pr: D
work: code
code: true
---

# Phase 9 — Keep the original claim through a delayed simulator takeover

**Goal:** A delayed simulator takeover must honor the claim and worker it originally observed.

**Outcome:** A replacement worker keeps its claim when an older attempt resumes. The simulator still detects lost claims and missing handover notes.

**Files to touch:**
- `skills/spec/tools/tests/simulator/computer.ts`
- The simulator session fixture if it stores retry state
- `skills/spec/tools/tests/simulator/carrying.test.ts` for the regression

## Implementation guidance

The random-order check on #176 failed with seed `503005978`, case 251. The same nine events fail on its parent. A delayed takeover observed no claim, then used the claim acquired by a replacement worker. The actual remote operation preserved the absent lease and refused the stale attempt.

Replay the original seed and the reduced trace. Compare the simulator with `commands/take-claim.ts` and `claims/take-claim.ts`. Check that the replacement keeps its claim and that a retry cannot displace it. Preserve both cloud safety assertions and the existing timeout and workload. Keep production code and the separate #174 silence issue unchanged.

The reduced case starts with no cloud workers.

```json
[[{"what":"bad tick","crew":"crew-alpha","nth":0,"luck":"answer lost"},{"what":"take away","crew":"crew-alpha"},{"what":"go on","which":0,"luck":"good"},{"what":"session","which":0,"does":"gives back"},{"what":"wait","seconds":1900},{"what":"launch in the cloud","crew":"crew-alpha","which":0,"nth":0,"luck":"good","arrives":false},{"what":"lane moves","which":0},{"what":"session","which":0,"does":"asks"},{"what":"goes wrong","which":1,"wrong":"conflict"}]]
```

## Deliverables

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.
