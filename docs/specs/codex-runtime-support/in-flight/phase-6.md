# In-flight state

**Last updated** 2026-12-14
**Active phase** 6 — Keep the workflow inventory current

## Where things stand

**58/59 complete. Phase 6 stays open at rank 50.** Private integration `566d65ae` passed the [installed one-spec Codex exercise](../research/phase-6/2026-12-13-installed-one-spec.md). A new client rejoined the original running controller turn. The controller verified two worker handoffs, closed both and refilled once. The normal installation and configuration were restored. No crew worker, controller or trial remains active. Preserve earlier uncertain claims and failed attempts separately.

## Ordinary crew on the release branch

The December 14 local follow-up to PR #82 uses the existing [crew commands](../../../../skills/spec/tools/commands/crew.ts) for both hosts. The Claude workflow defines the behavior. Codex supplies the current session, worker dispatch, observation and archive through the [native adapter](../../../../skills/spec/tools/runtime/codex/native-crew.ts). The named request starts in the main checkout with a joined spec. The controller creates the spec branch and places one worktree per lane. Dependent phases can reuse a lane. Only a completed merge-back counts toward the final PR. Project gates and shipping policy apply.

At `5752ce6`, the [ordinary crew regression](../../../../skills/spec/tools/tests/crew-ordinary-git.ts) runs the packaged command against real local Git with a simulated daemon and GitHub CLI. It starts without prepared worker branches, exercises nested JavaScript files, checks task authorship and handoff notes, reuses one worktree across two phases, and opens a simulated final PR held for review. A second case dispatches parallel lanes. The test drives the model's steps explicitly. The earlier live exercise used an isolated installation and remains a separate trial.

## Pick up from here

The release is paused. The local follow-up has not been pushed, merged or installed. Ordinary live GitHub and installed model behavior are still unverified. The older Claude terminal reconciliation test for a lost reply failed at the final witness check on both the PR base for these changes (`04afb74`) and the local follow-up. Preserve the pending delivery when that evidence is missing.

The [workflow inventory](../workflow-parity.md) still needs broader project and crew coverage, real cross-host compatibility, trusted hooks, upgrades, reinstall and recovery. Keep the frozen-plan status refusal open. Full frozen-suite, review, CI, publication authority and clean public verification remain outstanding. No new launch, live Claude call or publication is authorized.

## Earlier evidence

The [2.75.0 checks](../research/phase-6/2026-12-11-release-2.75.0.md) and [2.76.0 evidence](../research/phase-6/2026-12-11-release-2.76.0.md) cover earlier automation and installed refusal cases.

## Loaded hook paths after the 2.76.0 update

The configured Codex installation changed from 2.74.0 to 2.76.0 during the private cycle. The new installed fingerprint matched the release. A lookup bound to the already-running controller still returned four trusted paths under the missing 2.74.0 directory. A fresh lookup for the same directory returned four existing 2.76.0 paths marked modified. The execution root showed the same split. Do not claim automatic feedback from a listing or repair the old cache. Reopen normally for current paths and use explicit recall and validation until native review and delivery are confirmed. The isolated test installation remained unchanged.

## After 2.79.0

The README describes current setup and recovery. Keep ordinary resume, native hook delivery after upgrades, rollback, paired handoff and unattended scenarios open. See the [release checks](../research/phase-6/2026-12-11-release-2.79.0.md).

## December 12 · [Installed results](../research/phase-2f/2026-12-12-joined-pickup.md)

Track the executable revision for each case. Separate development copies carry the same version number as the release.

## December 13 · rank 50 · U · private handoff

Phase 6 stays open. Preserve the earlier evidence and all approvals. The [local checks and receipt comparison](../research/phase-6/2026-12-13-parity-results.md) cover package drift, registration, the [twelve workflows](../workflow-parity.md#private-caller-evidence) and isolated caller assertions. Private base `0a39e23c` already contained all twelve owner handoffs. This session used standalone Codex and file-backed transport. The existing version and CI configuration are unchanged.

The installed 2.89.0 named status observation at `8819ea94` refused an unrelated frozen plan. Preserve that refusal. The 2v fixture passed separately. No installed retry or activation was authorized. Local Git and copied package checks grant no public or mixed-host acceptance.

The [first caller](../research/phase-6/2026-12-13-installed-crew-results.md), [production assembly](../research/phase-6/2026-12-13-crew-assembly-results.md) and [isolated two-worker checks](../research/phase-6/2026-12-13-crew-groups-results.md) landed in private integration. The subsequent installed run above supersedes their pending one-spec acceptance. The alias, lost acknowledgement and process restart checks remain isolated evidence. No mixed-host or public approval follows.
