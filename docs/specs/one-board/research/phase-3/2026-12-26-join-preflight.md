## Findings that change the plan

- At the assigned base, core/progress.ts:25 and core/spec-state.ts:61 discard unlinked or nested boxes before plan/join.ts:59. First test through joinCommand appends an unlinked obligation beside a valid row and expects both origin refs unchanged. Today it freezes the mixed list.
- commands/join-tidy.ts:39,65 passes only pointers. tests/join-tidy.git.test.ts:38 even accepts a record without matching tasks. Seed real matching obligations, then change an edge and add an indented condition independently. plan/deliverables.ts:52 removes continuations that plan/entry-tasks.ts:21 ignores.
- mainline/committed-files.ts:16 filters both read paths before plan/revision/history.ts:11 can see history. A missing result also means invalid input.
- plan/read-plans.ts:93 overlays unsent changes. Only confirmed progress can justify removals.

## Engineering review and recon

Join and crew preview files, plan apply supplies a draft. All call commands/join.ts:113. Move creation into plan so upkeep uses the same record invariants without a command import (tests/runtime-boundaries.test.ts:139). Keep Markdown interpretation pure, next to task matching. Preserve existing tree recovery in plan/join-tasks.ts:21. Keep Git in adapters, reuse core/land-on-main.ts:26 for multi-file writes. No file at the size cap in this path. Use record fakes for races and Git only for actual Git reads or landings.

## Amendments

1. Carry raw progress and invalid history through the file reader. Check obligation coverage before freezing. Compare proposed tidy removals with confirmed tasks and joinedFrom on every landing attempt.
2. Scan all worktrees as plan/tidy-holders.ts:36 does, separate from deliberate join recovery. Check published settings, claims, sessions, export markers and source again on replay.
3. Pack complete creates against an advancing record view. Recover outstanding banners from the record. Start background work after allowed changes and consume a bounded report once in human reads.

## Defaults applied

Preserve uncertain content and explain the affected file. Use the existing board switch and card behavior for PR A.

## Forks for you

None.
