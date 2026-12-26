# Local CRM rehearsal before PR A

The overseer runs this locally from this branch with Bun 1.5.0. Keep the clone, names, commits and output on that machine. Use an existing read-only copy with an origin configured and both commits present in its object store. Point CRM at the folder containing docs/specs. Pin the snapshot time as well so live-session decisions repeat.

```bash
main=$(git -C "$CRM" rev-parse --verify 'refs/remotes/origin/main^{commit}')
record=$(git -C "$CRM" rev-parse --verify 'refs/spec-board-remote/record^{commit}')
at=$(date -u +%FT%TZ)
bun scripts/rehearse-plan-move.ts "$CRM" "$main" "$record" "$at"
```

For a mirror use refs/heads/main and refs/spec-board/record instead. The check reads local objects with lazy fetching disabled. It opens no hub and writes no refs, index or files. It uses the same eligibility and batch planners as upkeep. It considers recorded sessions at the supplied time. Main and the record alone cannot show claims, other branch changes or dirty worktrees, so the eligible set is an upper bound before those checks.

Review each proposed move against its original progress and phase files. Confirm that mixed or inline work without matching phases, frozen plans with no record and deliberate exports stay in files. Check that the batch fits 2,000 operations and that outstanding banners are separate from new enrollments. Report only aggregate counts and unexpected categories. A synthetic Git test covers a published export beside a movable plan and checks every local ref before and after.
