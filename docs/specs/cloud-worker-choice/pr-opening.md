# PR Opening for Cloud Worker Choice

## Spec state

Five code phases. **Ship C first**, then A, D and B. Follow the board for branch placement.

- **C · P0** · Phase 4 alone on `feat/cloud-worker-choice-pr-c` from main. Keep it independent of provider selection and the handoff release. For a one-spec crew, select C as ship-alone at initial start. Respect an existing phase 4 owner and branch. Start A from the merged fix.
- **A** · Phase 1 alone. It refactors the working Claude path and fixes its confirmations, retries and reports. Anton asked on 2026-12-26 to "Babysit and merge everything incrementally", so it no longer waits for 1a and 2.
- **D** · Phase 1a implements Codex against that contract and 2 enables single-phase choice. Cut it from main once A is merged. Unsupported Codex refills refuse explicitly.
- B · Phase 3 builds on phase 2's working launch and protections. Start from that result and merge after D. Release standing requests and remove the temporary refusal.

Check mixed versions at both provider release boundaries. D must protect its worker and move choices against Claude-only writers. B must protect its first incompatible standing request against an already running D coordinator. Reuse the hub tests for this evidence.

Use one version bump per PR. Keep PR and merge records on the board. Installation and real use after an authorized release stay with the release owner.

## Pre-PR checks

- [x] gate: pre-pr
- [ ] For C, check the new and reused branch cases through `tests/cloud-launch.git.test.ts` with a local origin and injected providers. A withdrawn launch must retry once from the verified tip. Credit the phase run.
- [x] For A and again for D, run `bun test ./skills/spec/tools/tests/cloud-launch.git.test.ts` once for claim ownership and branch recovery. Credit the phase run.
- [x] For D, trace one parked question through the same observer, numbered reply and handoff for each host. Check that the phase 1a trial record distinguishes actual provider results from fixture coverage.

PR D passed the gate on 2.111.0 with 282 tests and all 16 named Git cases. Both hosts use `observedCloud`, `passOnAnswer` and `carryAll` through delivery in `cloud-contract.test.ts`. The [phase 1a client trial](research/phase-1a/2026-12-26-1.3-trial.md) and [phase 2 crew trial](research/phase-2/2026-12-26-2.7-trial.md) distinguish live and injected evidence. PR B passed `bun run verify` on the 2.112.0 candidate at `7ae4f20b` with 242 tests across 30 files. The isolated picker and tick started 20 eligible phases and picked up a dependent phase after its prerequisite landed. Provider calls and lane preparation were simulated. No hosted workers ran in this check.

A private hub opened with 2.111.0 kept its writer 5 connection while the candidate saved a Codex refill with no workers. The old usage lease and launch admission produced zero external refreshes or starts. After removing the writer metadata and recovering the hub, the saved request remained and 2.111.0 still refused to write.
