# Phase 4 installed acceptance · 2026-12-11

**Group H passed on Codex and Claude Code.** The result covers named work in isolation. The controller installed the candidate temporarily on both hosts, ran real model turns, checked the resulting files and session records, then removed both test installations.

## Candidate and scope

| Fact | Observed |
|---|---|
| Archived source | `97a302b5c73bfa0eb0d1783732892487586de12c` on `feat/codex-runtime-support-pr-h` |
| Verified assets | 2.70.4 · `sha256:77ea5daf47c4bf7aea590986f531f4c5c317964fe913bd03f1db762d9629ebd0` |
| Reusable source root | `/Users/antonhaskevych/claude-worktrees/spec-driven/codex-runtime-support-pr-h` |
| Native marketplace | `spec-h-97a302b-l7bnn7` with local archive source. All 1,739 tracked files matched each installed copy. |
| Codex | CLI and app-server 0.177.1, Bun 1.4.4, configured local daemon, gpt-6.3-astra, never, dangerFullAccess |
| Claude Code | 2.1.346, claude-opus-5-5, existing bypassPermissions mode. Local plugin scope in the disposable project. |
| Test directory | `~/Downloads/codex-runtime-support-4-97a302b-L7bNN7/run` with separate `codex` and `claude` clones at `c562c4a1d014e9a25eea9bd4e6ac8e6f5631d4e0`, one worktree each, no remotes |
| Controller | Frozen group F driver from [source verification](2026-12-11-source-verification.md) for the assigned clone. Only the acceptance sessions used installed H. |

Codex loaded `~/.codex/plugins/cache/spec-h-97a302b-l7bnn7/spec-driven/2.70.4`. Forced discovery returned the main skill and all twelve aliases. The controller selected the installed skill by absolute path in native turn input. Claude's local install reported the marketplace folder `run/market/plugin` as its loaded path. Its init events identified the candidate as the only active spec-driven plugin. Only the disposable Claude project excluded the default plugin. Claude ran as a separate host without inheriting the controller’s Codex thread ID.

## What ran

- **Main and alias.** Both hosts returned identical tables within each host for `checkout phase 3a status` and the status alias with `checkout Phase-3a!`. Claude's Skill call passed the actual text to the main skill. Codex reported the loaded path, normalized request, revision, initiating thread and checkout. Its entry calls used one discovery page and verified the initiating ID. No Codex command used the legacy dispatcher.
- **Work and handoff.** Codex root `01a26739-463c-7b11-8c35-30d08610bcee` ran execute, update and handoff aliases. Claude sessions `f007d67a-2fc3-43d2-9a79-f925394c1168`, `b33df008-d1bd-4e08-a361-43ccafaf384c` and `ffa7f83d-36e0-4259-afa3-f9cb1845a7f5` exercised the equivalent aliases with managed actions excluded. Both selected 3a ahead of a ready neighbor. Both receipts contained project guidance `lime-74`, the phase-only playbook rule `pebble-81`, taxonomy area `storefront` and scoped ledger marker `jade-48`. Both agents corrected rejected bare filename evidence to `./receipt.md` and left the design gate unanswered. Each committed only the receipt, phase entry and local note. The neighbor and progress index stayed unchanged. Clean handoff commits were `693579f` on Codex and `0241876` on Claude.
- **Resume.** After the first Codex root was archived the checkout had zero occupants. Independent root `01a2673d-4efb-7e11-8a77-decf8899126e` recovered HEAD and the pending gate. Turn `01a2673d-4f9a-7680-8f60-b41334019937` completed at Stage A. Separate confirmation turn `01a2673e-1d87-7993-be10-debbe09e08e2` retained the resume request, used `--confirmed` and loaded the 3a execution pack. Claude session `b08309e8-50c2-4c99-91b6-8e388804eb28` also waited for a separate confirmation before loading execution context. Both recovered all four markers. Context confirmation authorized no edits.
- **Ambiguity.** Codex refused `checkout 3a status` through the execute alias before work. Claude session `64a6b0e8-1868-4213-9c85-d737ebc03e14` asked which of two specs an unnamed status request meant. Neither changed the checkout.
- **Missing asset.** A separate negative marketplace omitted only `skills/spec/taxonomy.md` before installation. Codex root `01a2673e-9333-79a1-841d-fc73db1e4d31` stopped at asset inspection with exit 1. Claude session `5d530daf-5142-4f5c-b5ce-5f84aeb8a759` reported the missing file during native interpolation. Claude returned process exit 0, so the error text and zero tool calls established the stop. Neither used a fallback.
- **Ordinary chats.** Codex `01a26739-1575-7a72-abc3-ce1b8b06eeec` and Claude `2a8730f4-687a-4c90-8f0a-947789bae642` answered a letter-count question with `7`. Both turn records showed zero tool calls, no spec pack or plugin discovery commands. The controller's separate discovery checks were outside those turns.

## Restoration and limits

Native uninstall and marketplace removal restored all 32 Codex plugin entries, eight Codex marketplaces, 554 Claude entries and four Claude marketplaces. One built-in Claude entry was briefly absent during comparison and returned on recheck. The controller removed only the automatically created test project trust and test hook state left by Codex after uninstall. Codex config and Claude settings matched their original SHA-256 values. Claude marked its two test cache copies orphaned for host cleanup. No manual cache edits.

All four owned Codex threads were archived after completion. Final enumeration found no test occupant. Temporary clones, marketplace folders and debug logs were removed. Filtered receipts remain in `~/Downloads/codex-runtime-support-4-97a302b-L7bNN7/evidence/`.

The default installation remains unchanged. A new source session must verify the group H revision above before use. This result does not establish automatic hook delivery, plugin-driven successor launch, shared ownership, publication or unattended work. Those gates stay open.
