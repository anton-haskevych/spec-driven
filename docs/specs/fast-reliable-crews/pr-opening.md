# Opening a PR for fast, reliable crews

## Spec state

Eight code phases, seven worktrees. During named crew startup select F and G as the two independent groups. Keep the existing review and release policy. No permission to merge, publish a release or deploy is implied.

- **Urgent fixes** use `feat/fast-reliable-crews` as their integration branch. Groups A (1), B (2) and C (3) start separately. D (4) starts with A+C integrated. E (5) starts with B+C integrated. D and E can run together. Merge each completed lane back through the existing workflow. Submit the integrated fixes without waiting for F or G.
- **F** carries 6 then 8 on one branch from main. Performance cleanup and contributor checks have no cross-group prerequisites. **G** carries 7 from main independently. Each gets its own PR to main. Neither needs code from the integration branch.
- Use the normal `feat/fast-reliable-crews-pr-<group>` branch naming with lowercase suffixes. One owner per worktree. Check the actual base before starting dependent work. The overseer owns integration and resolves skipped or parked tasks from the board. Do not infer completion from a lane closing.

## Pre-PR checks

- [ ] gate: pre-pr
- [ ] Check the affected ordinary host paths using the [fixture map](research/2026-12-18-craft-reuse.md). Verify scoped diffs, existing approvals, clean handoff and all task evidence for this PR.
- [ ] For A–E, replay 1a, the stopped pickup, both orders of the unrelated edit, slot six, simultaneous appends and stale takeover. Verify unchanged refusals, single release and no duplicate dispatch. Keep unresolved cases visible.
- [ ] For F, compare equivalent before/after reads, invocation counts, hook overhead, true violations and legitimate exceptions. Verify CI still rejects a raised lock and no dev package is imported by a shipped tool.
- [ ] For G, verify the installed Claude Code and Codex commands, fresh and retained sessions, alias scope, upgrade and rollback without extra setup. Record any host limitation. A simulated PATH switch alone does not meet this check.
- [ ] Confirm the target branch includes all required inputs. Report tests actually run, missing evidence, and any hold. Do not check off unrelated groups.
