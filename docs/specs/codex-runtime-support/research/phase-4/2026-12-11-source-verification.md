# Phase 4 source verification · 2026-12-11

**Group H passed source checks. Installed acceptance remains open on both hosts.**

## Provenance

| Evidence | Observed value |
|---|---|
| Clean starting HEAD | `78095900f98f4aa1729f71e73504ba87ce660f97` |
| Branch | `feat/codex-runtime-support-pr-h` |
| Cwd | `/Users/antonhaskevych/claude-worktrees/spec-driven/codex-runtime-support-pr-h` |
| Legacy checkout | `/Users/antonhaskevych/IdeaProjects/claude-plugins/spec-driven` |
| Read-only 2a driver | `/Users/antonhaskevych/claude-worktrees/spec-driven/codex-runtime-support-pr-f/skills/spec/tools/codex.ts` |
| 2a driver --assets | 2.70.4 · `sha256:20e2a025253d4bdb27204f7f0789e30c57739b705e8c6f77cfac11edaf8da3cc` |
| H source | `1b779b2618ce9347ea15ecab0462cc527f8f5b88` |
| H inspectCandidate | 2.70.4 · `sha256:77ea5daf47c4bf7aea590986f531f4c5c317964fe913bd03f1db762d9629ebd0` |
| Initiating thread | `codex/configured-local-daemon/01a2671d-5f17-72c0-860e-c13e4d0046fb` |
| Discovery | CLI 0.177.1 · app-server 0.177.1 · `/Users/antonhaskevych/.codex/app-server-control/app-server-control.sock` · 1 page, 5 loaded at successful entry, initiating thread verified |

The first bootstrap refused a separate idle root in this clone. After it ceased to appear, the unchanged driver verified the real ID and cwd, returned `Workflow: local-pilot` for `execute codex-runtime-support 4` and picked phase 4. No session was closed by this worker. Later reads reported eight loaded threads. The same driver ran explicit lesson recall, per-file and full doctor, gates, graph and readiness. Requests `update codex-runtime-support 4` and `handoff codex-runtime-support 4` retained their modes with resume context. It recorded two task ticks and the phase note locally.

## Group H checks

Bun 1.4.4. Counts overlap. All runs below passed with zero failures.

| Run | Evidence |
|---|---|
| Focused | 129 tests in 15 files covering invocation, candidate, pilot context and policy, project guidance, Claude wiring, request parsing, context and doctor |
| Fast | `bun run test:fast` · 2,126 tests in 285 files, no real Git calls reported |
| Git | 67 tests in nine suites · codex-entry, codex-packaged-entry, context-stored-runtime, pilot-workspace, record-command, record-readers, runtime-legacy-readers, spec-field-commands and workflow-capabilities |
| Other | `bun run typecheck`, `python3 scripts/version.py` (2.70.4), whitespace check, spec doctor and graph |

Tests first reproduced acceptance of an incomplete alias inventory, rejection of a valid loaded alias, a status write, unconfirmed execution, unrelated phase suggestions and managed repair instructions in local diagnostics. The copied-package socket fixture exercised actual CLI arguments, cross-root and duplicate refusals before discovery, Stage A and an explicit confirmation transition. Static checks preserve Claude interpolation and verify discovery is absent from ordinary startup wiring.

## Still open

The H package ran only in tests. The real workflow used the frozen F driver. No H install, model-selected aliases, ordinary installed chats or installed refusal scenarios were exercised. Run the group H row of [the release checks](../../pr-opening.md) when authorized. The default installation and personal settings were untouched. Shared writes, claims, placement, cleanup, publication and successor launches stayed unavailable.
