# Phase 2a source verification on 2026-12-11

**Group F is pending installed acceptance.** The source entry ran against the actual daemon in one model session. The shipped plugin still refused the original request. No native installation, profile or trust setting changed.

## Provenance

| Evidence | Value |
|---|---|
| Clean baseline | `7d5792ba01fad330a174f33ca4eab3634a04ba56` on `feat/codex-runtime-support-pr-f` |
| Source with final runtime assets | `2b17dc12ce24d1c7f7ce16387c02e48d4e0e2358` |
| Installed root | `/Users/antonhaskevych/.codex/plugins/cache/spec-driven-marketplace/spec-driven/2.70.4` |
| Installed and baseline source | 2.70.4, `sha256:a360223b13fb7b110dd62aa18a16a55e3d844d5c0357606e6f3963db0f03e593` |
| Changed source | 2.70.4, `sha256:20e2a025253d4bdb27204f7f0789e30c57739b705e8c6f77cfac11edaf8da3cc` |
| Source root and observed cwd | `/Users/antonhaskevych/claude-worktrees/spec-driven/codex-runtime-support-pr-f` |
| Managed checkout | `/Users/antonhaskevych/IdeaProjects/claude-plugins/spec-driven` |
| Native binding | `codex/configured-local-daemon/01a266ff-324d-7f51-87a8-2230d0c11b74` |
| Host | Bun 1.4.4, CLI 0.177.1, app-server 0.177.1, normal home `/Users/antonhaskevych/.codex` |
| Configured Unix endpoint | `/Users/antonhaskevych/.codex/app-server-control/app-server-control.sock` |

Each checkout's common directory was its own root plus `/.git`. The pilot had one worktree, no remotes and no entry in the managed checkout's worktree list. The original checkout and PR B were untouched.

## What ran

The installed entry for `execute codex-runtime-support 2a` returned `native entry: read-only probe validated only with CLI and app-server 0.167.0`. Initial source bookkeeping used lessonsCommand, doctorFileReport and doctorReport. No raw Claude dispatch or fabricated host identity was used.

A read-only inspection while the recon agents were active saw eight loaded threads. Three children in this checkout had matching native parent and spawn evidence and also inherited copied history. The final source entry reported one page, four loaded threads, the verified initiating ID and `Picked: Phase 2a`. It rechecked discovery on each operation.

The changed entry ran explicit lessons recall before the worktree ledger edit. The heading-only `ledger/gotcha-pilot-worktree-filter.md` produced `ledger entry has no frontmatter (needs kind, applies-to, created)`. The corrected file and index returned `doctor: clean (1 file)` each. The full report returned `doctor: clean (1 spec)`. Requests `update codex-runtime-support 2a` and `handoff codex-runtime-support 2a` retained their mode while loading resume context. Three verified tasks were ticked through that source entry.

## Checks and limits

- 143 focused tests in 23 files, including seven Git suites, frozen legacy enumeration with linked-tree control, stored claims, native transport, Claude context and reader regressions. Disposable origins showed no fetch, push, ref change or outbox creation during pilot work.
- 2,106 fast tests in 280 files, Git tripwire silent. Typecheck, frozen install, version agreement, graph, file checks and whitespace checks passed. The full pre-PR suite remains a release check.
- A copied-package socket fixture exercised recall, correction, update, commit and pickup by another process. This does not establish native installation or a second model session.
- No installed run of the changed assets, Stage A halt or separately confirmed Stage B pickup was observed. Follow skills/spec/installed-local-cycle.md only once native use of the candidate is authorized. Keep the phase and PR gates open.
