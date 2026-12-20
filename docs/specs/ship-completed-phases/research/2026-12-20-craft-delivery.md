---
date: 2026-12-20
wave: 1
lens: craft
slug: delivery
brief: product-brief.md
---

# Where the decisions and tests belong

*Immutable research snapshot. Source revision a58fd4d7, plugin 2.97.20. Paths start at skills/spec/tools unless marked otherwise.*

## Reuse and placement

Three read-only explorers checked the four implementation snapshots against the source. Keep the dependency graph in ready, decision data in the plan and command effects at the existing boundaries. File names below are candidates when a distinct responsibility no longer fits the adjacent module.

| Responsibility | Home and exemplar | Test cost |
|---|---|---|
| Release feasibility | Extract the structured result in `ready/delivery.ts:20–77` before rendering. If needed use `ready/release-feasibility.ts`, beside `ready/ready-set.ts`. | Pure phase fixtures, with exact cycle and unaffected picks |
| Correcting open work | Extend `plan/revision/transfer.ts:24–40,146–170` and its existing preview, validation and publication. Keep the current owner check in `commands/crew/controller.ts:43–62`. | In-memory board operations and one ordinary command replay |
| Completed work on a candidate | `crew/phase-evidence.ts` beside `crew/pickup-evidence.ts:13–23`. Read evidence at `crew/verified-handoff.ts:69–125`. Compute membership independently of layout like `pr/groups.ts:61–85`. | Decision matrix plus Git history containing a merge resolution and an unticked commit |
| Delivery attribution | `plan/delivery-history.ts` beside `plan/phase-stage.ts:10–20`. Keep transitions in `plan/pr-sync.ts` and `plan/ops/continue-branch.ts`. | Replay mixed lanes across three PRs and confirm actual remote readback in the ordinary fixture |
| Blocking new work | `crew/delivery-hold.ts` beside `crew/wait-state.ts:6–21`. Share the predicate among selection, admission and publication. | Cheap fake ticks plus one competing writer at the actual Git boundary |
| Two deliveries | Extract the scenario into `tests/crew-interim-git.ts`, like `tests/crew-prediction.ts` called by the ordinary Git fixture. Register through `tests/crew-overseer-command.git.test.ts`. | Real local origin, fake GitHub and daemon, no live release |

Keep existing named exports and typed factories. `skills/spec/principles.md:15–25,44–58` limits functions and files. At this revision `commands/crew/tick-refill.ts` has 288 lines, `runtime/codex/ordinary-crew.ts` 256, `board/load.ts` and `tests/crew-ordinary-git.ts` 248 each. Move only the decision or scenario in use. Leave host verification, scheduling order, raw Git, review approvals and polling in their current owners.

## Fixture map

- Extend `tests/ready-build-order.test.ts:196–225`, `tests/crew-readiness.test.ts:17–103` and `tests/crew-targeted.test.ts:49–61`. Compare prediction and actual picks, including a changed plan during placement.
- `tests/record-factories.ts:11–57`, `tests/fake-record.ts` and `tests/plan-revision.test.ts:63–180` cover transfer, preserved questions, late claims and lost replies. `tests/ordinary-revision.ts:46–100` uses update authority. Add proof under the real overseer.
- Reuse `tests/crew-tick-fast.ts:21–45` and `tests/crew-fake-deps.ts:29–44` for no-Git checks. Reuse `tests/continue-branch.test.ts:44–75`, `tests/pr-open.git.test.ts:204–230` and `tests/pr-merge.git.test.ts:118–155` for plan and remote effects. A synthetic green row cannot prove a held review resumes.

## Lessons and decisions for creation

The project ledger covers isolated runners, fake crew dependencies, merge-only edits, squash ancestry, nonqueueable writes and review IDs that stay active after fixes. Apply `docs/specs/_playbook/gates.md` including test debt checks. Keep safeguards on the ordinary caller, avoid another scheduler or monitoring service, and retain one controller per named run. Decide which evidence persists across releases, where to hold an attempted opening, and how older plans recover without guessing phase delivery.
