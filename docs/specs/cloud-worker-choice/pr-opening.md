# PR Opening for Cloud Worker Choice

## Spec state

Four code phases in two releases. Start from current main. Follow the board for branch placement.

- A · Phase 1 refactors the working Claude path, 1a implements Codex against that contract, and 2 enables single-phase choice. Each depends on the previous phase's code. Keep all three in one PR. Unsupported Codex refills refuse explicitly.
- B · Phase 3 builds on phase 2's working launch and protections. Start from that result and merge after A. Release standing requests and remove the temporary refusal.

Check mixed versions at both release boundaries. A must protect its worker and move choices against Claude-only writers. B must protect its first incompatible standing request against an already running A coordinator. Reuse the hub tests for this evidence.

Use one version bump per PR. Keep PR and merge records on the board. Installation and real use after an authorized release stay with the release owner.

## Pre-PR checks

- [ ] gate: pre-pr
- [ ] For A, run `bun test ./skills/spec/tools/tests/cloud-launch.git.test.ts` once for claim ownership and branch recovery. Credit the phase run. Trace one parked question through the same observer, numbered reply and handoff for each host. Check that the phase 1a trial record distinguishes actual provider results from fixture coverage.
