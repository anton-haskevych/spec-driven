# Publish and keep working

When several agents are preparing, reviewing and finishing specs at once, the person running them should ask once and move on. A change to one plan should cost roughly the work of handling that plan. Ordinary concurrency should succeed on the first attempt.

## Ship the two immediate fixes first

- **Publish one plan.** A session finishes a draft. Another session has committed a different draft and unrelated work on the same local main. Deliver only the first session's authorized documents without asking the person to reorganize Git.
- **Read one plan.** A session joins a plan while other worktrees are busy. Preserve any changes to that plan wherever they live. Avoid walking every other spec or checking holders for cleanup that would change nothing.

Next, prevent local publishers from racing at the remote destination. Then make a saved handoff survive the author's departure. Keep the existing prep, create, review, execute and handoff workflow. No extra commands, service setup or manual retries.

## Deliberately outside these releases

The [investigation](research/2026-12-27-parallel-work.md) also found an old-branch failure in automatic migration, image classification gaps, broad cache reads and separate crew freshness concerns. They deserve independent fixes where they recur. None is a prerequisite for publishing unrelated text or reading a single plan. Keep existing protection for unknown binaries. Keep explicit whole-branch pushes, release policy and legitimate conflicts intact.

No cache replacement, machine tuning, general scheduler, bulk migration, benchmark project, timed pilot or observation phase. Each release carries its own focused proof and can ship without waiting for the next.
