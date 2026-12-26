# PR Opening for Cloud Worker Choice

## Spec state

Three code phases in two releases. Start from current main. Follow the board for branch placement.

- A · Phases 1 and 2 share the host and observer. Ship the first usable single-phase workflow together. Unsupported Codex refills refuse explicitly.
- B · Phase 3 builds on phase 2's working launch and protections. Start from that result and merge after A. Release standing requests and remove the temporary refusal.

Use one version bump per PR. Keep PR and merge records on the board. Installation and real use after an authorized release stay with the release owner.

## Pre-PR checks

- [ ] gate: pre-pr
- [ ] For A, run `bun test ./skills/spec/tools/tests/cloud-launch.git.test.ts` once for claim ownership and branch recovery. Credit the phase run. Check that the trial record distinguishes actual provider results from fixture coverage.
