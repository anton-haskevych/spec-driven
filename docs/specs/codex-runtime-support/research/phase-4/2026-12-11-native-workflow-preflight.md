# Phase 4 native workflow preflight · 2026-12-11

## Findings that change the plan

1. The phase paths omit codex.ts:12–33 and runtime/codex/candidate.ts:12–19. A loaded alias needs its package checked before any native work. Glob discovery alone cannot prove completeness. Bun 1.4.4 parseArgs also silently accepts duplicate options.
2. Checking only command families at runtime/workflow-capabilities.ts:18–35 loses intent. A named status or Stage A request can reach a phase writer. Existing tests/workflow-capabilities.git.test.ts:11–48 pass a target without a mode.
3. The shared resume renderer at context/packs.ts:42 ignores the named phase and suggests a different one. commands/context.ts:100–112 omits the profile on this path. Source advice also originates outside the pack at doctor/joined.ts:24–25.

Paths are relative to skills/spec/tools. House precedents and test boundaries are in the recon note.

## Clean Code

| Rule | Verdict | Consequence |
|---|---|---|
| One reason to change | Amend | Separate argv validation from codex.ts process I/O. Test parseArgs tokens directly. |

## Clean Architecture

| Rule | Verdict | Consequence |
|---|---|---|
| Dependencies point inward | Keep | Resolve loaded paths at the host edge. Pass plain mode and target values to shared policy. |

## SOLID

| Rule | Verdict | Consequence |
|---|---|---|
| Single responsibility | Amend | Declare local permissions once for dispatcher, automatic steps and advice. Keep pending planning, review and hook operations independent. |

## DDD

| Rule | Verdict | Consequence |
|---|---|---|
| Named target invariant | Amend | A resume pack used for orientation must never retarget an update or grant execution. |

## Amendments

1. Validate the loaded skill path against candidate assets, bind its arguments via parseContextRequest and reject duplicate options or ambiguous commands. Require aliases and execution references. Keep direct requests working.
2. Carry mode in LocalPilot through both guard sites. Limit status and unconfirmed resume to observation. Preserve explicit confirmation and exact phase on Stage B. Test refusal before observers or writers.
3. Thread the profile through shared pack and joined diagnostics. Keep project rules and gate text as guidance within permissions. Show the selected playbook, local guide paths and scoped ledger without changing Claude inference.
4. Use small pure suites plus copied-package tests. Keep the near-cap entry suites within limits. Static skill tests cannot certify discovery or ordinary installed chats.

## Defaults applied

Keep the explicit pilot phase and original checkout requirement. Preserve Claude interpolation. Use the actual loaded path for alias selection.

## Forks for you

None.
