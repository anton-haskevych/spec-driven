# Project observation and native feedback · 2026-12-11

Three isolated workers started at `8765943`, which includes PR #63. They delivered board views (`9f5c8b9`), native hooks (`97e8813`) and the read-only entry (`7b6f140`). The controller merged the workers locally and connected the renderer in `810be3b`. See the [earlier integration](2026-12-11-first-integration.md) for the claim readers and board loader.

The combined candidate kept the development version 2.71.0. Its installed asset revision was `sha256:9c9e14524feaa90a5941e5306694203ca56d10c23e0d0be6c82530273237bac3`. It differs from the public 2.71.0 release. Bun 1.4.4 typecheck, 2,252 fast tests and the full suite of 2,804 passing tests completed with zero failures. The one skipped Git tripwire assertion ran in the fast suite.

## Phase 2b

The temporary installation ran on Codex CLI and app-server 0.177.1 and Claude Code 2.1.346. The disposable project held a file-backed spec, a joined spec and another machine's claim. The installed Codex entry ran eight reads covering the board, two filters, portfolio, named status on both storage modes, named context and local board. The installed Claude CLI ran the same board and table views. The v3 lane data, person rows and portfolio matched across hosts. All project checksums and remote refs remained unchanged. The local origin had no GitHub service, so both hosts showed unavailable PR checks.

A separate fixture returned a changed PR through a controlled GitHub CLI stub. The first attempt used the wrong asset flags and a merged PR on a spec outside focus. The corrected run checked the revision separately and displayed open PR 50, the queued owner and the pending warning. With origin offline, the native list alias labeled the cached and pending data. Neither test changed the remote refs or the queued intent bytes. Disposable Git regressions separately exercise managed PR sync, missing record refusal, mixed sources, tree hints and the absence of replay, registration and claims.

## Phase 4c

The installed plugin registered four Codex hooks. All four started untrusted. Explicit recall and doctor worked without native trust. An initial test copy had a comment added to the hook runner before packaging. Updating it through the native installer to the combined candidate caused all four hooks to require review again. The controller reviewed only the test plugin's hooks with the native CLI. Every installed file matched its packaged source.

A fresh root executed the assigned phase in an exclusive clone. The first multi-file patch received a matching project lesson before editing and a missing-frontmatter error afterwards. The next patch corrected the ledger without repeating the lesson. Per-file validation passed. Stop warned once about the unsaved spec document and the session ended without a commit. The trusted session's state disappeared on archive. A separate ordinary edit produced only the unsaved warning. Plain conversation and board observation received no hook feedback. Automated tests cover native parent and source checks, move/delete paths, malformed patches, cached plan changes and token-count guidance. The budget check depends on available transcript evidence.

An untrusted installation cannot run its cleanup hook. Its private test scope was removed explicitly after the owned thread was archived. The controller removed the temporary installations, marketplaces and test-specific trust entries, preserving unrelated concurrent updates. No hook bypass or personal workflow changes.

## Boundaries

This build adds observation and local feedback. It grants no shared ownership or write access. Managed launches, unattended workers and release acceptance on a future versioned artifact remain separate checks.

## Unreviewed local execution

A final guidance-only change in `4f1729e` clarifies that the agent runs fallback checks and continues without asking the user to review hooks. The installed revision was `sha256:ce23c53cd82dbd08da12437729b0b0cc6794b8360038b5c98a296935b86db09c`. With all four hooks untrusted, a fresh session received only a request to create one ledger entry in a disposable clone. It ran explicit lesson recall before the patch and per-file validation afterwards. The checker passed, only the requested file changed, and the user had no review task. Typecheck and 2,252 fast tests passed. After removal, the configuration, plugin inventory and marketplace records matched the state before this last check. The host can still display its own review notice.
