# Ledger Index (layout v1)

Warm cache for forward-propagating learnings. One row per ledger entry with its
`[applies-to]` scope tag. See `SKILL.md` for entry format and filtering rules.

## Gotchas
- `gotcha-a-fast-forward-looks-like-own-commits.md` — [phase 5+] — A startup fast-forward would count as progress, so merge-back uses --no-ff
- `gotcha-old-gates-have-their-own-ended.md` — [phase 2, 4, load-bearing] — Old gates keep their own idea of ended or taken
- `gotcha-workspace-lock-is-one-shared-name.md` — [phase 3+] — workspace.lock is one name for many locks, match by nonce
- `gotcha-refused-result-is-truthy.md` — [phase 4+] — A refused close or bind is an object, test `.ok`
- `gotcha-a-commit-can-still-refuse.md` — [phase 4, 5, load-bearing] — A commit can still refuse after the last check
- `gotcha-claude-keeps-an-idle-process-for-an-hour.md` — [phase 2+, load-bearing] — An idle process is no proof of work, look at the job and its claim
- `gotcha-ended-is-not-yet-reusable.md` — [phase 2, 4, 6] — Ended frees no slot, target or folder by itself
- `gotcha-silent-codex-thread-costs-a-tick.md` — [phase 4, 5, 6] — A silent Codex thread costs every tick its time limit
- `gotcha-new-group-member-is-not-a-survivor.md` — [phase 3+] — A new process in the group may belong to someone else
- `gotcha-an-unaccounted-row-keeps-dependents-waiting.md` — [phase 4+] — A bare row of a done lane phase stays until its work is found
- `gotcha-a-tab-is-reserved-before-it-opens.md` — [phase 4+] — A launched tab has no process yet, its start time is in a UUIDv7
- `gotcha-a-lost-reply-leaves-a-worker-without-an-id.md` — [phase 4+] — Find the worker by identity: one matching job, or the first input

## Principles
- `principle-no-wide-git-sweeps.md` — [general, load-bearing] — Run only the real-Git tests a phase names

## Domain

## Decisions
- `decision-another-phase-stays-out-of-leftover-edits.md` — [phase 5+] — Leftover edits hold other phases of the lane, a noted launch goes on
- `decision-everything-holds-unless-ended.md` — [phase 2+, load-bearing] — Everything holds unless its worker is ended
- `decision-only-closed-crew-launches-are-refused.md` — [general, load-bearing] — Only a closed crew launch leaves a release fact
- `decision-dependents-wait-on-landed-commits.md` — [phase 4+] — Dependents wait on landed commits, not on launch rows
- `decision-lock-without-a-record-holds.md` — [phase 3+] — Nothing can be proven for a lock without a record
- `decision-extend-pass-writer-for-locks.md` — [phase 3+] — One owner record per lock, written before it
- `decision-dead-workers-children-are-not-tracked.md` — [phase 2, 4, 5] — Commands left running by a dead worker are not tracked
- `decision-ended-claims-match-exactly.md` — [phase 4+] — An ended worker's claim goes by exact match, no receipt
- `decision-launch-repairs-that-stay.md` — [general] — Repairs of launches without a worker stay, with their replays
- `decision-told-to-stop-is-not-offered-again.md` — [phase 4+] — A stop before the claim closes the launch and stands the phase down

## Workarounds
