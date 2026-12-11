---
date: 2026-12-11
spec-phase-at-review: "1 — Show what the context pack actually contains"
agents: [principal-engineer, integration-architect, adversarial-tester, code-quality-reviewer, prior-art-reviewer]
slug: execution-context-boundaries
---

# Review — execution-context-boundaries

*Source of record. Do not edit. Actionable findings are extracted into the spec and ledger by this review.*

## Summary

**Fix then proceed.** Keep the three improvements and their order. A shorter path to the first failing assertion depends on two facts. The agent needs to know which instructions actually arrived, and the phase it starts must still be the one the user chose. A short, apparently complete phase can omit the approval kind. A long one can send the reader to obsolete tasks. Even a correct load can be undone by a claim retry.

Reviewed the whole file-backed draft at `5b1756e4ca79e8595983320fb290d678aa029881`. The clean clone had no remote. Phase 1 alone was ready. Phase 2 needs 1 and phase 3 shares files with 2. All belong to PR group A. No parent, cross-spec prerequisite, matching tag playbook or graduation candidate. Keep the project gates.

Three independent read-only Codex council seats reviewed the original. I checked their claims and corrected the recovery, target and test guidance before the specialist round. Five fresh read-only Codex specialists reviewed those working files with three concurrent slots, starting three then two. All five returned fix-then-proceed. No missing reports. I verified the sources and ran in-memory probes. No production incident or speedup is established.

## Forks put to the user

None. No change to scope, ownership, host authority, phase edges, deliverables or gates. The differences below concern compatibility and implementation details.

## Resolved by the synthesizer

1. Use coverage from the existing selection and budgeting steps. Preserve the parser's public row behavior and report uncertain coverage separately.
2. Recover tasks and notes from the effective plan. Block on an unresolved required source when the allowed locator cannot reproduce it.
3. Bind the choice at confirmation and enforce it through execution. Retain read-only inspection of completed phases and automatic selection for genuinely unbound requests.
4. Keep the approved assertion in the working decomposition. Preserve the original recon note and use observed traces for behavioral evidence.

## Findings

All 16 findings below are verified and accepted. Verification covers the source behavior or gap described, not the hypothetical downstream user action. Paths under `tools/` and mode files are relative to `skills/spec/`. S, F and D are the simplicity, flight-software and DX council seats. P, I, A, Q and R are principal engineering, integration, adversarial testing, code quality and prior art. Specialist numbers refer to their findings.

### High

1. **Keep live tasks recoverable.** Consensus · verified · S, F. `tools/plan/state-source.ts:61–94` overlays live tasks on file prose. `tools/context/packs.ts:74` clips that composite at 8,000 and points at the file. A fixture with 8,100 prose characters hid the live task and offered only the frozen file. Carry both sources through composition. Recover the effective list including queued changes or stop, even if the prose itself is missing.
2. **Recover the whole effective handoff.** Consensus · verified · P2, I1, A1, Q1, R1. `tools/plan/read-plans.ts:42–48`, `tools/plan/plan-intents.ts:80–83`, `tools/plan/phase-notes.ts:12–42`, `tools/context/in-flight.ts:7–15`. I overlaid a 9,000-character replacement on a layout 3 record. The fallback still named the older tracking ref. Adding a question gave 9,088 characters and a nonexistent local path because the merge drops `where`. Retain provenance through composition, including question-only notes. A locator must cover the effective content or identify a blocker. Keep whole file notes and other-phase scoping.
3. **Surface the approval kind.** Consensus · verified · P3, I2, A2, Q2. `tools/plan/state-source.ts:61–80,107–110` strips file frontmatter but keeps the record gate. `tools/plan/ops/set.ts:27–31` can change it. My short joined phase had an outward gate and a local design gate. The rendered entry contained neither kind (`tools/context/packs.ts:66–83`). Show effective metadata before applying the existing exception in `execute.md:116`. A generic Gate task cannot establish self-approval.
4. **Count omitted decisions accurately.** Consensus · verified · S, F, D. `tools/core/ledger-index.ts:9–23`, `tools/context/ledger-scope.ts:20–39`, `tools/context/packs.ts:112–135`. I reproduced 15 hidden phase rows labeled general, a single oversized priority row labeled “no rows apply” and an unrecognized bullet silently disappearing. Preserve typed rows through the cut, use the same priority for ordering and counts, and require index inspection for uncertain rows. Keep bounded recovery even if no names fit.
5. **Account for selected and missing playbooks.** Consensus · verified · S, P3, Q2, R3. The 4,000-character inner limit and 3,000-character aggregate limit hid my second playbook entirely (`tools/playbook/render.ts:4–8`, `tools/context/packs.ts:108–110`). Missing or invalid named files vanish before rendering (`tools/playbook/playbooks.ts:15–29,40–46`). Check the requested name against selection as in `tools/doctor/playbooks.ts:42–48`. Reserve recovery space for hidden sources. The six-line doctor excerpt at `tools/commands/context.ts:99` cannot guarantee visibility.
6. **Reject a substitute for a bound phase.** Consensus · verified · F, D, R2. My missing hint 8 selected ready phase 2. A matching hint can select a waiting or completed phase (`tools/context/select-phase.ts:11–21`). Use existing lookup and readiness before following a bound pick. A native exact target already has a check in `tools/runtime/codex/entry.ts:107–118`. An unavailable explicit target must never cause work on a replacement. Preserve inspection and held-phase rules.
7. **Keep confirmation through a claim race.** Consensus · verified · P1, I3, A3. “Yes” binds the suggestion in `resume.md:85–90` but `execute.md:52–58` retries when the user never named a number. Exercise a competing claim after a successful load. Stop on refusal for any confirmed target. Only an automatic unbound pick may be replaced. Revalidate after placement, joining and merges (`execute.md:42–62`).
8. **Check delivery of the entire result.** Unique-insight · verified · A4. The heavy test at `tools/tests/context-command.test.ts:145–166` stresses lessons and playbooks. With the other sections near their limits I rendered 34,753 characters, with pickup at offset 34,729. The current note limit is 8,000 (`tools/context/in-flight.ts:5`), above the older project lesson's 2,000. Keep the existing regression below 30,000. Exercise a combined fixture and a cut envelope. Recover the complete result or affected sources before trusting labels, without a new global limit.

### Medium

9. **Make native orientation match the binding.** Unique-insight · verified · I4. With two ready phases and a pilot bound to 2, the resume renderer suggested 1. `tools/commands/context.ts:110–112` omits the workflow from that input and `tools/context/packs.ts:42–47` uses the first unheld phase. Show the bound summary or block using existing orientation data. A different choice needs its own verified binding. Keep Stage A's halt and the original resume request (`installed-local-cycle.md:28–30`).
10. **Check lifecycle separately from readiness.** Unique-insight · verified · A5. `tools/ready/ready-set.ts:16–26` considers phase edges. `tools/board/lanes.ts:42–45` separately excludes paused and finished specs. Use the authoritative status from `tools/graph/spec-fields.ts:31–39` and `tools/graph/nodes.ts:93–99` when checking a changed plan. A status-only transition invalidates permission to continue automatically. Leave shared readiness queries intact.
11. **Avoid false code-map coverage.** Unique-insight · verified · Q3. With `git-seams.ts` and `fake-record.ts` against `docs/specs/fast-tests/code-map.md:13,23`, only the former survived. `tools/context/code-map.ts:1–15` checks the first path only and one match disables the fallback. Consider all paths in the file cell or require inspection when uncertain. Keep the ledger pointer with its row.
12. **Distinguish loading from authorizing work.** Consensus · verified · S, D and synthesis. `execute.md:18,28–36` can direct a supplied pack straight to §1, skipping the detailed checks. `resume.md:94–115,136–150` separates linked supplements and interrupted research from its shortcut and sends confirmed loads to execution. Route both through one checklist. Explicitly stop context-only loads. Preserve the native refusal path, scoped recall and the existing manual route. Test observed stops and reads separately from text wiring.
13. **Track the approved test without rewriting recon.** Consensus · verified · D, S. `execute.md:84–96,102–114,124–140` freezes recon before amendments. Keep the original candidate there. Carry the final assertion in decomposition through the real red step. Cover a replacement, a missing harness and zero discovery. Wiring checks alone cannot show which test ran.

### Low

14. **Keep the changes cohesive.** Unique-insight · verified · Q4. `execute.md` has 251 lines and `tools/tests/skill-wiring.test.ts` has 223. `principles.md:21–25,48–61` sets code size and reuse constraints. Replace duplicate prose and use a focused sibling suite before a test file would reach 250 lines. This is a growth risk, not a claim about unwritten code.
15. **Record the alternatives.** Unique-insight · verified · R4. The original `design.md:35–43` gives benefits only. `create.md:49–64` asks for the strongest alternative. Explain the costs of whole-file fallback, generic hint selection, duplicate reading paths and choosing a test only after review.
16. **Correct the PR reference.** Unique-insight · verified · I5. `tools/pr/groups.ts:61–68,120–121` and `tools/plan/docs/pr-doc.ts:55–60` give group A the branch `feat/faster-execute-context-pr-a`, confirmed with the pure branch helper. Remove the hard-coded unsuffixed branch from `pr-opening.md`. No placement or branch change.

## Rejected or unverified

- **Contradiction · verified · D, F4 above.** Retiring only explicit supersession markers would revive summary-retired entries. `tools/tests/ledger-index.test.ts:49–62`, `tools/doctor/ledger.ts:42–52` and `docs/specs/codex-runtime-support/ledger/INDEX.md:27` establish current behavior. Preserve it. Keep parser diagnostics separate from rows consumed by doctor and lesson insertion.
- **Superseded · verified · S, P2, I1, A1, Q1, R1.** Preserving the existing board locator alone cannot reconstruct overlaid tasks or merged notes. Use it only when sufficient. Likewise, fitting live tasks alone cannot make omitted local guidance complete.
- **Contradiction · verified · R2 and council F/D.** A blanket readiness veto in the shared selector would break read-only inspection. `tools/tests/context-command.test.ts:106–114` selects held or completed phases, `tools/tests/context-fixture.ts:19–21` marks phase 1 done, and `update.md:17` needs task inspection. Enforce the binding where execution intent is known and check the returned pick. `tools/phases/find-phase.ts:5–8` resolves identity only.
- **Unverified · A4.** The combined size is reproducible. A particular host silently cutting exactly at 30,000 is unproven. It might provide a saved result. No host-specific cutoff or latency claim enters the design. Real before/after timings and installed-host behavior remain implementation evidence.

## Extraction and limits

Ledger decisions cover effective sources, confirmed targets and the test proposal. Keep the three-phase plan and all nine tasks. No managed plan mutation is needed. Board registration, sharing, publication and successor launch were excluded. Managed and installed-host comparisons remain pending for implementation. The review commits locally only.
