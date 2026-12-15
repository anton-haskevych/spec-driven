# Fast Tests — Product brief

**What would break for a user if this test disappeared?** Start there, before spending effort on speed.

Anton and the agents working on this plugin need fast feedback on every change. On PR #83, testing took 96m 40s and the live two-row recovery test failed. A separate test spent 41.62s on a test-only approval sequence and passed. On the Mac, the suite that already excludes real Git still took 143.81s. [Measurements and limits](research/2026-12-14-test-costs.md).

## What changes

1. Stop growth first. Detect expensive patterns as agents work, cap each existing occurrence and generate one checklist from the same scan. Show the live caller, cost evidence, proposed action and surviving protection.
2. Drop duplicate coverage and obsolete private flows. Challenge production logic that creates avoidable checks or approvals. Preserve genuine choices, user work, ownership and recovery on both hosts.
3. Deliver the smallest verified fixes first. Batch a repeated transformation only after a representative replacement detects the original bug and measurably saves time.
4. Reduce setup in the remaining suites and simplify repeated product work using evidence from the real caller. Keep real Git, process and package tests wherever the boundary changes the result.

## What success means

Target a 100× reduction in both local fast feedback and comprehensive CI test time. Measure local full runs separately. Keep the ordinary commands and existing playbook gates. Agents own discovery, verification and checklist updates. Anton has no new routine command, approval phrase or maintenance task.

The first delivery ends after 3d with prevention and measured savings. Final acceptance requires the [performance and coverage evidence](pr-opening.md). Faster subsets, dropped assertions without equivalent protection, increased timeouts and additional runner capacity cannot stand in for work removed.

## Scope

The plugin's own tests, their fixtures and guards, repository checks, and production paths proven to repeat unnecessary work. Preserve the supported Claude and Codex workflows. A change to an intended user decision requires a separate product decision. No rollout to other projects or changes to their conventions.
