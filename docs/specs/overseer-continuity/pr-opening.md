# PR opening for overseer continuity

## Spec state

Five code phases in three PRs. On first named start use `crew start --spec overseer-continuity --ship-alone A,B,C` through the ordinary release-aware runner. Each group targets main. No empty final PR is needed.

The default preview puts 4 and 5 in the same PR as 3, creating two release loops. The recorded plan passed the branch checks with A, B and C shipping separately on the 2.99.0 source. Older runners may reject cross-group release waits. Use a compatible release for execution and keep the dependencies intact.

- **A · phases 1 → 2 → 3.** Improve existing handoffs, pass corrections to workers and fix pause and recovery behavior. The shared acceptance contract must be available in the installed predecessor before automatic launch. The release owner records deployment of 3 after authorized publication and verification.
- **B · phase 4** and **C · phase 5** can then proceed in parallel from main. Each proves its own host and can ship first. Codex owns native guidance and Claude owns the main skill's hook wiring. A owns shared interfaces, workflow guidance and common fixtures.
- Each release owner refreshes main and takes the next version at PR preparation. Serialize version declarations and any shared packaging edits at integration. Preserve existing review holds. A named crew already in progress keeps its recorded layout.
- After each authorized host release, verify the installed version and observe two successive switches on a disposable ordinary crew. Record the destination, continued worker identity, retained correction, late stop and first outcome. Keep missing evidence visible. Do not make a branch wait for its own released installation.

## Pre-PR checks

- [ ] gate: pre-pr
- [ ] Confirm the relevant [caller cases](technical.md#5-host-contracts-and-evidence) ran during implementation with the phase's focused fixtures. A covers the pause race. B and C cover their own host. Reuse passing checks.
- [ ] Include the version change for this release. If hook registration changes, check [the installation boundary](../_ledger/gotcha-changed-codex-hooks-stop-the-codex-install.md) before merge and report any trust decision separately.
