# In-flight state

**Last updated** 2026-12-15
**Current work** Verify ordinary [6b](../phases/phase-6b-review-and-continue.md) commands on existing specs independently of [6a](../phases/phase-6a-plan-in-the-project.md) planning acceptance. Preserve end-to-end [6](../phases/phase-6-compatibility-gates.md) coverage.

## 2.93.0 candidate

Use the public skills in an ordinary checkout. Start with `resume <spec>` and compare the source, status, handoff and suggested phase. The new packaged checks cover the public aliases, an update, a note and a release. The separate Claude CLI entry was exercised with a disposable checkout. These checks do not establish live cross-host transfer.

The shared crew test now starts the parallel case from files and retries enrollment. The serial case reconnects before the final PR step. Git is real and the daemon and GitHub service are simulated. The previous private scheduler and its dedicated end-to-end driver are retired. Supporting fixtures for remaining fault tests live under `tests/support/`. Treat older private path references below as historical.

## Earlier release

**Published 2.92.0** at [7e0ef4a5](https://github.com/anton-haskevych/spec-driven/commit/7e0ef4a5b651c19f0c358f7cf4d59b9f4e580f56). The marketplace checkout recognized the Desktop controller and returned the isolated Phase 6 pack. Codex still selected 2.91.0 at the [release check](../research/phase-6/2026-12-14-release-2.92.0.md). The local updater requires a merged PR. This direct commit has none.

**Next for Phase 6.** Recreate the file plan and prior branches below in disposable Git. Verify enrollment and branch recovery before dispatch, then follow one real worker through handoff and refill. Check the active package first. Preserve the existing file-backed port plan and the independent `fast-tests` work. This note grants no live Claude or release authority.

## December 14 Desktop crew failure

The installed 2.91.0 overseer stopped before launching a worker for `fast-tests` with “Cannot verify the initiating Codex session and checkout”. Desktop showed two active chats in the main checkout. Its app server held the calling chat open while the shared daemon reported it as unloaded. The daemon listed 17 other sessions, five in the same directory.

The next two conditions were found by inspection. The project enables recording with docs on main. At `c0d69da8`, `fast-tests` was in files only, with phases 1–3 shipped in PR #48, 3b next in B and C following B. The checkout was behind, with local edits, an existing `feat/fast-tests` worktree and a prior `feat/fast-tests-pr-a` branch on origin. Recreate these conditions away from the live project. The separate crew workaround provides no installed acceptance evidence.

Start Phase 6 with the [named crew task](../phases/phase-6-compatibility-gates.md#start-an-existing-spec-from-desktop-or-cli). See the [execution map and test gaps](../research/phase-6/2026-12-14-desktop-crew-recon.md). Keep 6a and 6b open until their own acceptance checks pass.

### Local Desktop unblock

The development candidate `sha256:e8edf79a92f0ad836b0566d45b61178742366f4fd9534019102d4318a838747b` verified the initiating macOS Desktop chat while the 0.177.4 daemon listed 17 other threads. The calling app server held this thread's file open for writing. The entry checked the root metadata and project without reading messages. This check covers the caller only. Preserve an absent Codex overseer until ownership can be established.

The ordinary `fast-tests` alias returned `Overseer: this session` in the main checkout after accounting for an empty, stood-down legacy board run. A direct probe in the separate clone refused the directory mismatch. The `spec-execute` alias with the explicit original project and related exclusive clone returned the complete Phase 6 pack. The pilot acquired no claim. Use explicit edit checks when the chat and the checkout differ.

The [published package](../research/phase-6/2026-12-14-release-2.92.0.md) repeated both checks after the version bump. No live board join, placement, worker launch, handoff or refill was attempted.

## 6a · Local branch verification, December 14

The branch routes ordinary planning through the shared commands. A fresh Codex session used the development skill from a checkout with a local Git origin and no settings. Given an agreed name and a request to keep empty calendar days visible, it wrote the brief and guide, recorded the original words on a Codex card, published only those files to the disposable origin, ended registration and stopped for approval. An unrelated staged file remained staged.

Separate scripted runs exercised the ordinary commands on two independent origins with the same spec name. Each produced one plan, one card and its own tasks. The packaged CLI tests also simulate a lost Git response, concurrent edits, interrupted progress-file creation and fresh readback. Tests now check actual command coverage without copying the historical phase lists, function names or an exact count of user turns from a private run.

**2.91.0 candidate, [PR #83](https://github.com/anton-haskevych/spec-driven/pull/83).** Installed through the native installer from the frozen package in a disposable home. A live Codex author reached the brief stop, saved a correction, ran both research lenses, accepted the fixture design decision and created the board plan in the same session. The first fresh published read refused the implicit board. The status reader now uses the same origin settings as creation. The regression failed before that correction and passed afterwards. A fresh session with the corrected installation reported the published revision and phase. Independent Git readback confirmed the revised brief, two research snapshots, one plan and one card. A second project with explicit settings used the same spec name and a different origin. Its scripted creation and duplicate refusal preserved the first project and all unrelated staged work.

**Remaining verification.** [2.91.0 main CI](https://github.com/anton-haskevych/spec-driven/actions/runs/49454419006) passed. Verify the ordinary planning workflow on the selected public package and compare the user steps across hosts. The local tests used temporary Git origins and the normal Codex daemon. No live Claude, production boards, GitHub project writes from the fixture, or independent review were exercised.

**Test cleanup.** Reuse the existing production handlers. The tests now exercise board defaults, independent registrations, refusal without writes and recovery after a lost response. The maintenance pass removed unused test-only writers, repeated private scenarios and assertions tied to historical paperwork. The full Git suite remains part of release verification. Keep future cleanup with the workflow being changed.

## December 13 baseline

Private integration `566d65ae` passed the [installed one-spec Codex exercise](../research/phase-6/2026-12-13-installed-one-spec.md). A new client rejoined the original running controller turn. The controller verified two worker handoffs, closed both and refilled once. The normal installation and configuration were restored. No crew worker, controller or trial remains active. Preserve earlier uncertain claims and failed attempts separately.

## Ordinary crew on the release branch

The December 14 local follow-up to PR #82 uses the existing [crew commands](../../../../skills/spec/tools/commands/crew.ts) for both hosts. The Claude workflow defines the behavior. Codex supplies the current session, worker dispatch, observation and archive through the [native adapter](../../../../skills/spec/tools/runtime/codex/native-crew.ts). The named request starts in the main checkout with a joined spec. The controller creates the spec branch and places one worktree per lane. Dependent phases can reuse a lane. Only a completed merge-back counts toward the final PR. Project gates and shipping policy apply.

At `5752ce6`, the [ordinary crew regression](../../../../skills/spec/tools/tests/crew-ordinary-git.ts) runs the packaged command against real local Git with a simulated daemon and GitHub CLI. It starts without prepared worker branches, exercises nested JavaScript files, checks task authorship and handoff notes, reuses one worktree across two phases, and opens a simulated final PR held for review. A second case dispatches parallel lanes. The test drives the model's steps explicitly. The earlier live exercise used an isolated installation and remains a separate trial.

## Pre-merge snapshot (historical)

At this checkpoint the release was paused and the local follow-up was unpublished. Ordinary live GitHub and installed model behavior are still unverified. The older Claude terminal reconciliation test for a lost reply failed at the final witness check on both the PR base for these changes (`04afb74`) and the local follow-up. Preserve the pending delivery when that evidence is missing.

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
