# PR Opening for Cloud Worker Choice

## Spec state

Five code phases. **Ship C first**, then A and B. Follow the board for branch placement.

- **C · P0** · Phase 4 alone on `feat/cloud-worker-choice-pr-c` from main. Keep it independent of provider selection and the handoff release. For a one-spec crew, select C as ship-alone at initial start. Respect an existing phase 4 owner and branch. Start A from the merged fix.
- A · Phase 1 refactors the working Claude path, 1a implements Codex against that contract, and 2 enables single-phase choice. Each depends on the previous phase's code. Keep all three in one PR. Unsupported Codex refills refuse explicitly.
- B · Phase 3 builds on phase 2's working launch and protections. Start from that result and merge after A. Release standing requests and remove the temporary refusal.

Check mixed versions at both provider release boundaries. A must protect its worker and move choices against Claude-only writers. B must protect its first incompatible standing request against an already running A coordinator. Reuse the hub tests for this evidence.

Use one version bump per PR. Keep PR and merge records on the board. Installation and real use after an authorized release stay with the release owner.

## Pre-PR checks

- [ ] gate: pre-pr
- [ ] For C, check the new and reused branch cases through `tests/cloud-launch.git.test.ts` with a local origin and injected providers. A withdrawn launch must retry once from the verified tip. Credit the phase run.
- [ ] For A, run `bun test ./skills/spec/tools/tests/cloud-launch.git.test.ts` once for claim ownership and branch recovery. Credit the phase run. Trace one parked question through the same observer, numbered reply and handoff for each host. Check that the phase 1a trial record distinguishes actual provider results from fixture coverage.
