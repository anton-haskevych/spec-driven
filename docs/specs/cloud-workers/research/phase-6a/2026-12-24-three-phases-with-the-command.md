# Three phases with `crew launch … --cloud` (2.106.0), December 24, 2026

Phases 1, 2 and 3 of `overseer-continuity`, sent by an overseer on Anton's Mac: 1 alone, then 2 and 3 side by side.

| Phase | Started | Finished | Built in | Tests in `verify` at the end | Tasks |
| --- | --- | --- | --- | --- | --- |
| 1 | 04:26 | 04:41 | 14 min | 135 | 8 |
| 2 | 04:42 | 04:54 | 11 min | 192 | 4 |
| 3 | 04:43 | 04:59, then waited for the overseer's answer until 05:02, done 05:04 | 16 min and 2 min | 234 | 7 |

Every phase was read by the overseer and `bun run verify` was repeated on the Mac: no difference. 2 and 3 merged into the shared branch without the overseer's help.

## Cost

- The week stood at 58.3% before the first real start and at 59.1% after the third phase (57.4% at 03:45, before the start that failed). Other crews worked on the same account all the
  time, so 0.8 points for three phases is an upper limit, not their price.
- Read it with `claude -p "/usage"`, then `cachedUsageUtilization` in `~/.claude.json`, which has a decimal.
- On the Mac the three phases took nothing but the overseer's own checks. They took no slot. What a phase would have used here was not measured: these phases have no heavy build.

## The local crews

From 03:45 to 05:04 the crews of the CRM project went on as before: `competition-directory-enrichment` 6cp and its babysitter and the `website-posts` babysitter ended and were
closed, `competition-directory-enrichment` 6cqaa was started. None was told to restart. All workers from before 2.106.0 had ended before the first start.

## What came up

| What | Result |
| --- | --- |
| First start at 03:45 | Dead at once. Another project had saved a setup script in the shared cloud environment that did `cd /home/user/crm`. The crew showed `working · nothing pushed yet` for 31 minutes, until the overseer looked. **Fix for 7a** |
| Which environment | `--cloud` takes Claude's default. Solved with `remote.defaultEnvironmentId` in `.claude/settings.local.json`, in the main folder and in each lane folder by hand, because a new folder doesn't get that file. **Fix for 7a** |
| A stop (`crew give-up`) | Works. Its message even woke the dead session, which checked out the branch, pushed its start and a clean stop with `Spec-Ack: 1`. So one message can revive a failed start. It took five minutes to close |
| Launching the same phase again | Works. The new branch starts with the two empty commits of the stopped one |
| A question (phase 3, q1) | Works. The wait ended at once, the answer on the board went out with the next tick, the worker went on within a minute. But the worker reads the overseer's answer as `anton-haskevych: "…"`. **For 7a** |
| A move | None came up |
| `Weekly Claude limit: not known` | Claude's cached value was out of date. `/usage` refreshes it. **For 7a** |
| `crew wait` | One session that directs two crews can wait for one of them only |
| `Read before it starts` | Stopped `overseer-continuity` 2 for "merge-back only" and `cloud-workers` 6a for "released". Both plans were sound |
| `phase tick --evidence` | Refuses "December 24, 04:26". It wants a link, a date like 2026-12-24 or a path |
| `plan show` | Names the Mac as the place of a cloud worker |

## What only a Mac could show

- A cloud worker can't try things that need a real Claude chat or the person's transcripts. Phase 3 asked for that and went on when it had the results.
- The new reader of overseer chats was run on real transcripts here. That is how it came out that `claude --bg "plain text"` marks our text as typed by a person.
