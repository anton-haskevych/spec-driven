# Rank 41 · 2u · Questions and parking

Read-only Codex wave, callers and fixtures. Both reports returned. Paths below start at skills/spec/tools.

## Seam

- At 22e7ec7b execute.md:30,211–212 the worker parks in files and records the answer in the person's words. At 6e621674 execute.md:30,116,224–225 and SKILL.md:129 the board also supports a versioned selector and gate evidence. Neither asks to ask. e23bce1e and 8819ea94 share the private question path.
- runtime/codex/coordination-request.ts:95,203 → question-request.ts:55–175 includes a publication question. question-selector.ts:13 omits body and recommendation. board-decision.ts:66–98,134–149 and runtime/claude/active-answer.ts:48–79,103–135 bind replies to typed codes. The latter is reached by tests/installed-claude-board.ts:87,92. No ordinary installed shared write. crew/managed-worker-question.ts:105–131 also reads gate text and requires the original registered worker.
- tests/installed-codex-question-cases.ts:168–198 preserves a distinct cross-host respondent after the asker ends. Keep that separate from recovery of a current worker.

## Reuse

Use board-invocation.ts:70–88 for original-turn consumption, registered-question.ts:53–99 for scoped selection, paired-questions.ts:73–100 and commands/managed-questions.ts:82–147,184–203 for authority and stamps. questions/plans.ts:61–96 handles gates and conditional resolution. Keep planning-decisions-native.ts:59–87 for native attention, adjacent turns and paged history.

## Testing estimate

Start in the registered exactQuestion at tests/question-coordination.ts:74–107 via tests/record-plan-changes.git.test.ts:128–139. Run GIT_ALLOW_PROTOCOL=file bun test ./skills/spec/tools/tests/record-plan-changes.git.test.ts -t 'approved board command exactQuestion'. Expect landed and one attributed q1 for a full park request without a reply. Today it refuses full text or asks again on truncated input. Reuse board-command-fixture.ts:22–43,84–103 and question-history.ts:11–65. Add history faults for changed prompts, native attention and lost sends. Avoid installed pilots and mixed host trials. board-decision.ts (249), coordination-request.ts (241), tests/codex-board-decision.test.ts (240) and tests/question-coordination.ts (235) need small or subtractive changes. Keep interpretation separate from I/O. The 294-line installed scenario needs reduction before extending it.
