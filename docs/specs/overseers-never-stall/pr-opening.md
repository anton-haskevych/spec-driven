# PR opening for Overseers Never Stall

## Spec state

- **A ships first.** On a fresh named start set `--ship-alone A` and verify the saved layout before the first tick. Preserve existing holds. On resume inspect the current layout before changing anything.
- Before automatic refill, use the current controller's ordinary park operation on phases 2 and 3 to wait for A's verified merge on main. The overseer owns the evidence question. Preserve other questions. A and its sitter must remain eligible. A single skipped tick cannot span review.
- After verifying A's reviewed head and merge on the default branch, answer both scheduling questions with that evidence. Respect existing pauses. B and C each integrate that main revision before edits.
- **Integration PR.** B and C can run together. D consumes both published lane handoffs, E follows D and F follows E. Confirm every expected change on the actual candidate. No phase depends on its own merge, deployment or installation.
- The entire release follows the existing review and release policy. Only separately authorized operations can merge or install the plugin.

## Pre-PR checks

The assigned opener verifies the common checks on each candidate head. For A, leave the integration trial pending. For the final PR, verify A has landed and use the integration trial. A check on an earlier head never certifies a later one.

- [ ] gate: pre-pr
- [ ] **A only.** Record isolated proof that a real first worker finished after the originating turn ended and one successor started without another overseer request. Include both hosts, revocation, stale controller and denied fallback. Preserve a real PR hold.
- [ ] **Integration only.** Record the five-controller FIFO trial, two distinct winners, lost and duplicate notifications, verified next work after restart, mixed-version admission and both host paths. Confirm there is no seventh execution or duplicate send.
- [ ] Check the combined diff against the current main and the other active spec's actual edits. Preserve unrelated changes. Reuse the phase evidence and quick gate on unchanged code. Keep fault replays and full audits outside routine checks.
- [ ] Record which source and installed revisions the evidence covers. After a separately authorized release the release owner verifies both installations and observes a real normal run. No release operation is part of a phase's completion.
