# Opening a PR for fast, reliable crews

## Spec state

Eight code phases use seven worker lanes over time. The final PR opener also needs the integration checkout. At the first named crew start the agent must pass `--ship-alone F,G` and confirm both groups use main. The board’s PR letters alone do not set this. On resume preserve the actual layout and outstanding jobs. Keep the existing review and release policy. No permission to merge, publish a release or deploy is implied.

- **Urgent fixes** use `feat/fast-reliable-crews` as their integration branch. Groups A (1), B (2) and C (3) start separately. D (4) starts with A+C integrated. E (5) starts with B+C integrated. D and E can run together. Each lane worker refreshes with `merge-back`, runs the indicated gates and performs the authorized lease-checked `merge-back --push` at handoff. Refresh and rerun gates if a sibling wins the push. Submit the integrated fixes without waiting for F or G.
- **F** carries 6 then 8 on one branch from main. Performance cleanup and contributor checks have no cross-group prerequisites. **G** carries 7 from main independently. Each gets its own PR to main. Neither needs code from the integration branch.
- Use the normal `feat/fast-reliable-crews-pr-<group>` branch naming with lowercase suffixes. One owner per worktree. Check the actual base before starting dependent work. The overseer verifies integration, tracks holds and coordinates recovery. With no explicit ship setting the named crew holds all three PRs for review. Pass the hold to each babysitter. The final PR can go to review while F or G continues. Keep tracking them after that PR merges and spec-branch mode ends. Do not infer completion from a lane closing.

Until a compatible release is installed, the overseer must use the existing workflow. Check delivery independently of a missing tick notice. Preserve unresolved assignments and approvals. Do not assume this spec’s recovery behavior is already available. Before integrating shared files, refresh the target and verify earlier changes survived, especially A/C/G’s tick and instructions. Keep any authorized release metadata changes with one owner against the latest main and verify version consistency. Opening a PR does not publish a plugin release.

## Pre-PR checks

The pre-PR gate applies separately to the integration head (A–E, group `default`), F after 8, and G after 7. The worker preparing each PR runs the checks and leaves results tied to the head. The assigned PR opener verifies or runs any missing checks before opening, including on the combined head. Refresh evidence after a head change. Shared checkboxes alone cannot attest to any head.

- [ ] gate: pre-pr
- [ ] Check the affected ordinary host paths using the [fixture map](research/2026-12-18-craft-reuse.md). Verify scoped diffs, existing approvals, clean handoff and all task evidence for this PR.
- [ ] For A–E, replay 1a, the stopped pickup, both orders of the unrelated edit, slot six, simultaneous appends and stale takeover. Verify unchanged refusals, single release and no duplicate dispatch. Keep unresolved cases visible.
- [x] For F, compare equivalent before/after reads, invocation counts, hook overhead, true violations and legitimate exceptions. Verify CI still rejects a raised lock and no dev package is imported by a shipped tool. [Evidence and host limits](research/phase-8/2026-12-18-8.5-measurements.md)
- [ ] For G, verify the installed Claude Code and Codex commands, fresh and retained sessions, alias scope, upgrade and rollback without extra setup. Record any host limitation. A simulated PATH switch alone does not meet this check.
- [ ] Confirm the target branch includes all required inputs. Report tests actually run, missing evidence, and any hold. Do not check off unrelated groups.
