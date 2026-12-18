# Phase 3 readiness recon

## Seam

Paths start at skills/spec/tools. The named crew sees buildBoard’s ranked, safe, preferred rows (board/lanes.ts:54–55). commands/crew/tick-ports.ts:24–35 also synchronizes PRs and consumes a plan notice. Use board/load.ts:87 instead. commands/crew/tick-refill.ts:31–52,77–137 selects continuations and eligible rows. crew/ordinary-picks.ts:68 and crew/pick.ts:38 enforce outstanding work before truncation. crew/background-admission.ts:52–86 rechecks under lock.

## Reuse

Read machine-index.ts:64 and machine-participants.ts:72 in crew, count uncovered jobs via ordinary-capacity.ts:46 and local reservations via reservations.ts:18. Check workspaces/coordination.ts:62 without publishing a marker. Use plan/state-source.ts:60 with plan/revision/preview.ts:110–152 after plans. pr/groups.ts:61 owns release membership. ready/ready-set.ts:39 owns shared file waits.

## Testing estimate

Start with a named calendar crew using tests/crew-tick-fast.ts and board-factories.ts. In tests/crew-readiness.test.ts exercise a transfer marker, then one and two free slots. Run bun test crew-readiness.test.ts. Current order output lacks the refusal and first choices. Compare independent expected choices with captured tick launches. tests/plan-priority.test.ts:11 stops at pickRows. Extend tests/ordinary-revision.ts:45 for native observation with the Claude trap. Avoid growth in board/load.ts (243 lines) and tests/crew-ordinary-git.ts (249). No tests during exploration.
