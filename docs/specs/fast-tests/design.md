# Fast Tests — Design

## Start with the failure

For each related group, trace a supported entry point to an outcome. Name the faulty change that would hurt a user and check which existing test would catch it. Apply [Tests at the right grain](../../../skills/spec/principles.md) and the personal test-quality guidance. Record one disposition before optimizing.

| Decision | Use when | Evidence to close |
| --- | --- | --- |
| Delete or combine | Another case detects the same defect, or a retired behavior has no remaining consumer | Name the surviving case or show why the path is obsolete. Check imports, dynamic entry points and stored recovery records before removing helpers. |
| Simplify production | A test protects needless repetitions, obsolete steps or internal call order | Show the normal caller still delivers the intended result and that distinct failures remain observable. Preserve user decisions and authorization boundaries. |
| Rewrite setup | A valuable decision replays unrelated setup | Use the smallest typed input or existing contract-tested fake. Make the replacement fail on a representative defect, restore the code and compare timings. |
| Keep | The actual boundary matters or the evidence for removal is insufficient | Name the unique failure and why cheaper coverage misses it. A reviewed keep stays capped. |

For refusals, verify what stays unchanged. For recovery, distinguish an operation that never happened from one accepted before a reply was lost. Preserve exact syntax where it is a public contract. A passing test of an unused route cannot establish the live behavior.

## One source for prevention and cleanup

Use the existing ast-grep, import and Git checks. A source finding means “look here.” A lock entry caps growth at that site. Neither says a test is worthless. A separate runtime view catches expensive repetition behind unchanged syntax. Timings guide review because contention makes hard per-case wall-clock rules unreliable.

The lock describes accepted occurrences. The generated agent checklist shows them grouped by caller and shared cause, with advisory findings clearly separated. Source changes determine whether a finding is gone. A checkbox records a decision without granting a lint exception. The scanner, comparison and checklist contracts are in [technical.md](technical.md).

## Choose the next batch

Protect a failing live workflow first. Then prefer the largest repeatable saving for the least effort and risk. Compare affected runtime, expected fraction removable, number of callers, confidence from a pilot, effort and consequences of a wrong rewrite. Keep local fast and CI savings separate. Charge shared work once. Re-rank after each batch.

For example, one package inspection helper can affect dozens of files. Fourteen setup findings in `tree-work` accounted for about 0.7s in CI. Sweep those after the shared causes. Preview a structural edit, exclude cases whose purpose is the expensive boundary, prove a small batch, and expand only the same shape. Never automate deletion from a matching name alone.

## Delivery decisions

- **A is complete.** Retain the Git suffix and reason inventory, import checks, PATH tripwire, contract suites and optional `GitSeams`. The [November review](reviews/2026-11-13-seam-reach.md) explains the original dependency choices.
- **B is independently useful.** Install the lock and worklist, remove demonstrated waste and deliver measured improvements. Start from the current merged code. No board, land or remote refactor is required first.
- **C removes repeated work.** Seed fresh independent worker state. Measure production observations and simplify only demonstrable duplication. Split large workflow matrices. Identify any remaining missing Git dependency in 3a, then migrate surviving cases in 4–8. Phase 9 checks the whole result.
- **Isolation takes precedence over sharing.** Reuse a repository within one file only with demonstrated restoration. Keep separate clones or processes for actual races, uncertain writes and restart. Never share mutable state between files.
- **Normal use stays simple.** Keep `bun run test:fast` for local feedback, `bun test` for comprehensive tests and `bun check` for types. Integrate checks into existing automation. Track total gate time as well as test time, including any work moved outside a suite.
