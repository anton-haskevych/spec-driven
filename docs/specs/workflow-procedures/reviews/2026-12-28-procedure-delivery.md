---
date: 2026-12-28
spec-phase-at-review: 1 Deliver a complete independent review
agents: [principal-engineer, integration-architect, adversarial-tester, code-quality-reviewer, prior-art-reviewer]
slug: procedure-delivery
---

# Review of procedure delivery

*Source of record. Do not edit. Corrections belong in the spec and ledger.*

## Summary

**Fix then proceed.** Keep one dispatch and the packaged guides. A direct PR hold can disappear between display and enforcement. A phase's current readiness cannot say what a returning worker was sent to do. Test what each recipient receives and what the next action permits.

Four council reports arrived first (simplicity, flight software, daily user and developer experience). Their verified corrections went into the working spec before the five specialists above reviewed it independently. Three delegate slots required staggered starts in each round. No reports were missing. All five recommended corrections within the design.

I compared this folder with origin/main at `af8a4aa28` before edits. It matched despite divergent local main. Evidence below uses the installed 2.118.17 package and published code. Tool paths are relative to `skills/spec/tools/`. Guide paths are relative to `skills/spec/` unless qualified.

Board plan v1 has 20 open code tasks across five phases. No separate approval, question, claim or standalone check needs moving. The crew prediction was review first. Tasks 2.1 and 4.4 consume the shared entry and sender from phase 1. Tasks 3.3 and 3.4 consume phase 2's assignment and build procedures. Phase 5 exercises the destinations delivered by 3 and 4. Keep the five merge waits and the independent planning path after phase 1. No graduation candidate or tag playbook applied.

## Forks put to the user

None. No change to product scope, release order, approval requirements or board criteria.

## Resolved by the synthesizer

- Select each worker procedure within the verified launch limits and the current eligibility decision. Those sources answer different questions.
- Preserve recovery details ahead of long instructions, using the original result and existing Stage B checks.
- Verify each handoff at its receiver. Exact guidance, selected overrides and actual reports determine what the sender can claim.

## Findings

1. **High · consensus · verified · integration architect, adversarial tester, code quality reviewer. A displayed hold can be lost.** In 2.118.17, `context/babysit-pack.ts:33–35` checks the hint case-insensitively while `runtime/codex/invocation.ts:38` checks the third argument literally. I exercised the installed pack and passthrough parser with `commands/pr/merge.ts` using a stub runner and failing CI. Both `babysit alpha B HOLD` and final-group `babysit alpha hold` showed a hold but reached the CI failure. The explicit lowercase group form refused at the hold. A spec named `hold` alone set no hold. No merge ran. In phase 3, parse the accepted forms consistently and check refusal before CI, including a stricter worker hold.
2. **High · consensus · verified · principal engineer, adversarial tester, flight software. A ready phase can exceed the worker's brief.** `crew/prepare-worker.ts:57–75` puts merge-only limits and notes in the brief. `crew/assignment.ts:7–33` lacks both. In `context/worker-startup.ts:49–93` changed progress loses the placement shortcut without necessarily stopping. Exercise reopening after launch. In phase 2 keep the restriction at the producer and stop on conflict. Distinguish a file answer delivered with a relaunch from no answer and a recorded decision (`oversee-crew.md:228–229`, `core/park.ts`, `execute.md:27`).
3. **High · consensus · verified · integration architect, prior art reviewer. Finished work has a correction path.** `commands/crew/start-check.ts:106–124` and `tests/launch-worker.test.ts:183–205` identify one new review on a held head. A completed phase alone cannot distinguish this from ordinary completion. Carry the existing marker into phase 2 selection. Preserve the shared final PR exception for phase 3 (`oversee-crew.md:197`).
4. **High · consensus · verified · flight software, code quality reviewer, prior art reviewer. A middle cut can hide the only recovery path.** `context/worker-result.ts:5–12` retains the assignment and appendix. Both host adapters prepend prose. Keep the recovery header visible, count only the original assignment and simulate losing the middle despite intact tags. Direct execution lacks this file (`commands/context.ts:181`). Exercise cuts before the pack through both entries with the existing Stage B check (`resume.md:97–105`, `tests/context-limits.test.ts:21–40`). The project's execute-pack headroom lesson records real size pressure. A future cut is a test scenario. Phase 1 must also recover truncated reviewer bindings before delegation.
5. **Medium · unique-insight · verified · simplicity. Claude has a separate briefing step.** `spec.ts:8–13` only decorates stdin context. Codex maps a bare crew request to its briefing in `runtime/codex/invocation.ts:40`. Phase 3 must connect the existing Claude briefing to the role decision in `commands/crew/show-crew.ts`, once, without altering raw reads.
6. **Medium · unique-insight · verified · simplicity. The review guide alone omits ordinary steps.** Review §§0, 4 and 8 depend on the main skill's preconditions, decisions, report and menu. Check combined inputs through closing, crediting instructions already present.
7. **Medium · unique-insight · verified · daily user. Senders can report different facts.** `SKILL.md:211–212` and `native-entry.md` allow Codex to forward and follow observable results. Claude reports the launch only. Check the receiver independently and preserve this distinction in phases 1 and 4.
8. **Medium · consensus · verified · daily user, developer experience. Creation stops on an existing plan.** `SKILL.md:72` and `create.md:5–11` require refusal and separately authorized revision. Exercise both entry forms before registration or mutation in phase 4.
9. **Medium · unique-insight · verified · developer experience. Guide-only edits need delivery coverage.** `scripts/phase-tests.ts:11–41` and `tests/instructions.ts:4–9` do not select the Codex delivery test for every relevant Markdown edit. Use an always-selected caller check or extend selection. Verify missing instructions as well as missing files.
10. **Medium · consensus · verified · principal engineer, code quality reviewer. Council brevity can distort the request.** Review §2 preserves exact words and audience. The default council brief asks for shared questions, plain language and a short explanation (`skills/persona-council/SKILL.md:37–48`). Keep the caller's required material intact. Test what seats actually receive.
11. **Medium · unique-insight · verified · adversarial tester. Registration can change selected overrides.** `runtime/codex/entry.ts:11–19` resolves paths before `commands/session.ts:35–39` can advance main through `publish/sync-main.ts:39–52`. Refresh affected bindings after an update through the same resolver, preserving refusal for malformed overrides without registering twice.
12. **Medium · unique-insight · verified · code quality reviewer. A persona body can assume missing skills.** `agents/code-quality-reviewer.md:7–18` relies on two frontmatter skills. Codex gives the body only (`runtime/codex/personas.ts:25–30`). Make the bundled body identify how to load both from its package when absent. Preserve project overrides and helper limits. Check the receiving delegate in phase 1.

## Rejected or unverified

No finding was dropped or left unverified. The worker and truncation scenarios describe risks in the proposed delivery change. They do not establish an incident. The isolated hold check establishes inconsistent enforcement at the merge guard only. No live merge, implementation or host acceptance run was part of this review. The project lesson on divergent main does not authorize resetting this checkout.
