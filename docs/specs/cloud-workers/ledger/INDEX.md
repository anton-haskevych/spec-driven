# Ledger Index (layout v1)

Warm cache for forward-propagating learnings. One row per ledger entry with its
`[applies-to]` scope tag. See `SKILL.md` for entry format and filtering rules.

## Gotchas
- `gotcha-branch-tools-reach-the-real-hub.md` — [general, load-bearing] — only on a copy with a local bare remote; tell every helper
- `docs/specs/_ledger/gotcha-parity-table-reaches-main-before-its-code.md` — [general] — the parity table can land before its code and fail the test everywhere
- `docs/specs/_ledger/gotcha-bun-glob-braces-dont-match-a-slash.md` — [general] — a slash inside glob braces matches nothing, so a source scan passes empty
- `docs/specs/_ledger/gotcha-tests-run-from-the-repo-root.md` — [general] — Run `bun test` from the repo root, with exact files
- `docs/specs/_ledger/gotcha-some-tests-fail-on-a-cloud-machine.md` — [general] — four files fail there on every branch: root, and Git's own settings
- `gotcha-a-higher-number-hides-a-lost-answer.md` — [phase 5, 7] — don't send the next message while an answer is unconfirmed
- `gotcha-a-question-is-found-by-its-time-not-its-id.md` — [general] — an unsent question can change its id or vanish; keep who asked and when
- `gotcha-a-simulated-process-makes-one-call-at-a-time.md` — [general] — `atOnce` above 1 hangs there; play two ticks

## Principles

## Domain
- `domain-what-phase-1-prepared-for-the-launch.md` — [phase 4, 4a, 5, 7] — what admission, hosts and simulator can do already, and what is left
- `domain-what-carrying-needs-from-the-launch.md` — [phase 4, 4a, 5] — base, a row for its folder, its branch open, a spec on the board
- `domain-what-the-cloud-brief-needs-from-its-caller.md` — [phase 4, 5] — what the launch hands in, and what the worker was promised
- `domain-what-talking-leaves-to-phase-7.md` — [phase 6, 6a, 7] — a tick can start a phase in the cloud; what filling still needs

## Decisions
- `decision-off-unless-asked.md` — [general, load-bearing] — opt-in only; prove the normal path never touches the cloud
- `decision-one-id-for-worker-and-claim.md` — [phase 1, 4, 4a, 5, load-bearing] — two ids free a phase that still runs
- `decision-land-the-tip-then-tick.md` — [phase 4, 4a, 5] — the commit that names a task can't always be pushed itself
- `decision-only-we-end-a-cloud-worker.md` — [phase 1, 4, 4a, 5, load-bearing] — one lifecycle; "done" and late pushes end nothing
- `decision-a-running-phase-can-move-to-the-cloud.md` — [phase 5, 7] — Anton: yes; the wish is saved on the worker's row
- `decision-cloud-workers-have-no-limit.md` — [phase 4, 5, 7] — Anton: unlimited; every count names its place
- `decision-crm-owns-its-own-cloud-runs.md` — [phase 6, 6a, 7a] — Anton: this repo tries it on itself, CRM runs its own
- `decision-the-first-three-phases-are-the-trial.md` — [phase 6, 6a, 7, 7a] — Anton: no approval stops in phase 6
- `decision-a-start-that-never-came-goes-on-here.md` — [phase 5, 7] — closed after 15 minutes, never started again in the cloud by itself
- `decision-a-moved-phase-never-starts-here-by-itself.md` — [phase 6a, 7] — a move whose cloud start failed waits for a person
- `decision-what-the-overseer-types-for-the-cloud.md` — [phase 4, 5, 7] — stop is `give-up`, back is a launch without `--cloud`
- `decision-a-crew-sends-a-phase-to-the-cloud-once.md` — [phase 7a, general] — the cloud first; what was begun here or came back stays here
- `decision-a-dead-machine-stops-the-filling.md` — [phase 7a, general] — one dead start: nobody for an hour, then one at a time

## Workarounds
