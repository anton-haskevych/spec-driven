---
date: 2026-12-25
wave: 3
lens: craft
slug: cloud-hosts-and-tests
brief: product-brief.md
---

# Cloud hosts and tests

*Source of record. Preserve this snapshot for spec creation.* Read after [routing](2026-12-25-wave-1-where-cloud-means-claude.md) and [recovery](2026-12-25-wave-2-codex-turns-and-recovery.md). Paths start in `skills/spec/tools/`.

## Verified

| New surface | Named example and placement |
|---|---|
| Codex Cloud adapter | `runtime/codex/cloud-host.ts` exporting `codexCloudHost` follows `runtime/claude/cloud-host.ts:7–10,21–27,39–65` and `runtime/codex/worker-host.ts:5–14,60`. Compose real dependencies in `commands/crew/worker-hosts.ts:16–34`. Add the destination to the exhaustive host table at `crew/host-traits.ts:24`. |
| Turn I/O if distinct | `runtime/codex/cloud-turn.ts` beside `runtime/codex/worker-start.ts:6–19` and `worker-send.ts`. `runtime/codex/own-server.ts:20–39` illustrates streaming but ends the child and drops an unterminated tail. A separate process entry is conditional on trial evidence. If needed, `runtime/codex/cloud-turn-main.ts` follows `commands/crew/coordinator-main.ts`, with registration in repository `knip.jsonc:3–13` and `runtime/package/candidate.ts:14–18`. |
| Adapter tests | `tests/codex-cloud-host.test.ts` follows `tests/cloud-host.test.ts:11–32`. Typed, file-local scripted events and captured inputs, independent of the real CLI. |
| Instructions if split | Keep shared examples in `../cloud-worker.md` as read by `tests/record-tick.git.test.ts:220–223`. Sibling `../cloud-worker-codex.md` and `../cloud-worker-claude.md` can supply only differing preconditions and attribution. `crew/cloud-brief.ts:40–59` must embed everything a worker needs. List any new Markdown assets in `runtime/package/candidate.ts:19–35`. The package glob alone cannot notice a missing file. |

## Reuse and test cost

- Factor only the repeated destination decision from `commands/crew/launch-worker.ts:94–96` and `crew-board.ts:172–175` into existing pure crew rules near `crew/rules/slots.ts:15–39`. Exercise both defaults, both overrides and local requests through actual callers. Reuse `tests/crew-in-hub.ts:35–119`, `cloud-filling.test.ts:19–113` and `cloud-commands.test.ts:22–51,89–105` for a delayed move, refill after takeover, same-count change and failed starts through foreground and coordinator passes.
- Share the provider label and session reference used by `commands/crew/launch-in-cloud.ts:48–56`, `show-crew.ts:97–100` and `cloud-filling.ts:38`. Use a real thread identifier when there is no verified link. Keep Claude's differing capacity and silence thresholds. Check absent identity and wrong-provider usage, including both runners and a stream. Extend `tests/crew-fake-deps.ts:35–72` with a throwing Codex Cloud host. See project ledger `gotcha-crew-fixtures-must-catch-claude-in-both-runners.md`.
- Keep provider identity conversion out of shared push parsing (`crew/cloud-observer.ts:21–32,46–74`). Extend `tests/cloud-brief.test.ts:44–59` and `cloud-observer.test.ts:22–40` for both providers and a conflicting session trailer. Check new package assets through `tests/codex-candidate.test.ts:84–104` and imports through `packaged-imports.test.ts:7–29`.
- Reuse `tests/hub-cloud-writer.test.ts:11–38`, `hub-open.test.ts:26` and `cloud-worker-claims.test.ts:43–116` for a legacy active request, minimum writer with no worker, damaged metadata, an already open writer, missing worker and explicit release. No new storage harness.
- Keep the existing launch and message simulator (`tests/simulator/cloud-launch.test.ts:14–72`, `cloud-talk.test.ts:18–230`). Its local fallback expectation at line 36 needs separate coverage for a cross-provider failure and permitted local overflow. Extend `tests/cloud-launch.git.test.ts:31–160` for actual branch and claim behavior. Keep `tests/cloud-carry.ts:13–26` with real Git tests.
- Add split JSON lines, early receipt then failure, busy resume, approval, interrupt and disconnect to the new adapter test. Only the real trial can establish provider access. Leave shared runners, numbered questions, landing, branch cleanup and local daemon ownership intact. Avoid a parallel scheduler or a separate board protocol.

## Decisions for the spec

Decide how to bind a saved environment to the right repository and account, and how much of the worker text merits separate assets. Establish turn ownership and safe detachment with the trial before adding a background entry. Cover both the user-visible stop result and how the crew resumes after losing its client.
