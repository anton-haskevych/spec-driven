# Babysit Mode

## Overview

Verify the assigned PR group and stop if any phase is open. A status-only request stays read-only. If assigned an existing PR, verify its checkout and follow only that PR. Otherwise open the authorized group once. Keep the same claim and clock across an interrupted wait.

A delivered hold survives fixes and approvals. Wait for current checks, fix failures in scope and recheck each new head. On green under a hold, label the PR and stop. Merge only with authority and verified checks and approvals for that head. Reconcile an uncertain merge before acting again. Report the outcome and outstanding work.

## Assignment and mode

Execute launches with `spec.ts launch babysit <spec> <group>` after handoff. `rest` is `<spec> <group> [hold]`. The pack lists the group's phases.

Apply these rules in order, including after a restart.

1. An explicit `hold` in the request or verified launch always wins. On green label and stop (§3b), even after approval.
2. Otherwise an approved PR can proceed on green for the approved head. Check the overseer's approval evidence or `gh pr view <n> --json reviewDecision` for `APPROVED`. Recheck after a push.
3. Otherwise use **Standing ship mode** in the pack. An upgraded board owns `ship:` even when cleared. Only the file owner reads the file. Then project `pr.ship` applies. Respect the assigned mode and any stricter hold. With neither setting the final PR and requested releases default to hold-for-review, ordinary babysitting to auto (§3). Never infer an unset value from an unavailable plan. Without Bun use [the authoritative plan](references/plan-changes.md) and settings.

Every command below is `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts …`; `<n>` is the PR number `pr open`
printed, pinned for the whole babysit (a spec with two groups has two PRs).

### Verified interactive handoff

When the handoff already identifies a PR, use only that PR in its assigned existing checkout.
Verify the repository, group, branch, full head and base before starting. Stop if the checkout
is missing, dirty, occupied or uncertain. Skip the open step for this handoff. A current red
check can need a fix. Checks from a different commit cannot guide the decision.

Keep the mode delivered with the request. A delivered hold survives review, fixes and head
changes. A new approval on the fixed head cannot turn that session into a merge session.
After a head change, obtain fresh checks and review for the new commit. Never reuse the old
merge approval. A status-only session remains read-only throughout.

Before an authorized merge, recheck the exact head, approval, review threads, checks and
deployment requirements. Stop on a hold or uncertain evidence. If the merge reply is lost,
reconcile the same PR before any further action. Verify the method and merge commit separately.
Report any deployment still owed for that commit. Only report a verified close after the
required gate is live, the claim is released and the close check succeeds for this work.

## How to run the commands

For PR targets and command options see [Remote](references/tools/publication.md#remote).

| Command | Bash call | Takes |
|---|---|---|
| `pr status`, `pr log`, `pr rerun`, `pr merge`, `claim` | foreground, default timeout | under 60 s |
| `pr open` | foreground, `timeout: 180000` | up to 90 s while CI registers |
| `pr wait <n>` | **`run_in_background: true`** | up to 25 min, then exits once |

- **The last stdout line is the result** (`PR #<n>: …`, `PR: …`, `Merged: …`, `Rerun: …`, or a
  `pr <verb>:` refusal). Earlier lines are detail. The exit code means nothing: the CLI exits 0.
- **Waiting is `pr wait` in background Bash, and nothing else.** Claude Code re-invokes this session
  once when it exits. The notification carries the output file's path, not the output: `Read` that file
  and take its last line. Never wait with `sleep`, a loop, `/loop`, CronCreate, ScheduleWakeup or Monitor:
  each burns turns or dies at its own cap.
- **One wait per PR.** Start a new `pr wait` only after the last one's notification.
- **Lost the wait or resumed in the same assignment?** Check claim ownership and `pr log <n>`. Keep the
  same PR, work, hold, claim and clock. Resume the interrupted step, starting a new wait only if
  the old one is gone. If §4 released the claim, use its explicit restart procedure only when authorized.
  Stop on competing ownership or an uncertain result.

## 1. Start

1. **Claim the PR**: `claim take <spec> pr-<group>`. `claim refused:` → print who holds it, where and
   since when, and end. Never `--take-over` unless the user says so.
2. **Verified existing PR?** Pin its number as above and skip opening it. Otherwise **verify this PR head before opening.** Read the group's pre-PR checks in `pr-opening.md`, including named gates.
   Compare the actual branch and full HEAD with the preparing worker's or CI's passing evidence. Run missing checks
   here, including checks on the combined integration head. Reuse a pass recorded for this same HEAD. A checked box or task commit alone cannot certify a pass.
   Never open with a failed or unknown required check. **A failed one is yours to fix first**, the way *Red* → *Ours* (§2)
   says: a lint error, a wrong character or a missing import is work, no reason to stop. Commit, `spec.ts push` and check
   again. Stop (§4) only where §2 says to, or when an assignment of a crew forbids the fix. Recheck HEAD after checks and repeat
   for a changed commit. Preserve existing approval and review holds.

   **Open only when needed**: `pr open <spec> <group>` (ready, never draft). Pin `<n>` from `PR: #<n> …`.
   - `marked ready · CI skipped on <sha> — push a new commit` → *Retrigger* (§2) once.
   - A `pr open:` refusal → *Stop and ask* (§4).
3. **Start the clock**: `pr log <n> --start <spec> --group <group>`. The limits count from here.
4. **Wait** (background): `pr wait <n>`.

## 2. Act on the wait's verdict

Polling leaves unrelated crew writes available. On a writer or assignment refusal after a wait, check the original checkout, PR head, recorded events and board state. Keep the claim until ownership and publication are clear. A lost reply or a missing log entry cannot authorize repeating a GitHub action.

| Last line | Do |
|---|---|
| `PR #<n>: green · …` | auto: §3 Merge · hold-for-review: §3b Hold |
| `PR #<n>: red · …` | `pr status <n>`, then *Red* below |
| `PR #<n>: cancelled · …` | `pr status <n>`; a cancel with no newer run reads `infra: yes` → `pr rerun <n>`, wait |
| `PR #<n>: conflicting` | *Conflict* below |
| `PR #<n>: none · no checks on <sha> …` | `git fetch origin` and `git merge-tree --write-tree origin/<default> HEAD`: a conflict → *Conflict*; a draft → `pr open <spec> <group>`; else *Retrigger* |
| `PR #<n>: none · CI skipped itself …` | *Retrigger* (a re-run doesn't fix a skip) |
| `PR #<n>: none · required checks not passed on <sha>: <name> missing/skipped …` | First as for `no checks`: a conflict or a draft. Else compare the name in settings `checks.required` with the job's name in the workflow, and read that workflow's trigger and the job's condition. The branch lacks a fix that is on `origin/<default>` → merge it, run `gates.after-merge-main`, push. The name and the trigger are right → *Retrigger* once. Wrong name, or a trigger that leaves this PR out → §4 with the check's name; never drop it from the setting |
| `PR #<n>: timeout · …` | `pr status <n>` for what is still running, then one more wait; a second timeout in a row → §4 |
| `PR #<n>: merged · …` / `closed` | Someone else finished it: `pr merge <n>` lands a missing merge line (a joined spec: the PR document) on a merged PR; report (§3) and end |

After each nonterminal action, wait again (background `pr wait <n>`). A hold ends at §3b.

**Red.** Read each failed row's facts in `pr status`:
- `infra: yes` → `pr rerun <n>`. `still running — wait` → wait, then re-run. The attempt cap
  (2 re-runs per run, GitHub's `attempt` ≤ 3) refusing → §4. Never re-run a test failure, even a flaky
  one: it gets fixed in this PR.
- The same "service is down" line (e.g. `Stripe sandbox unavailable:`) fails runs again and again but
  reads `infra: no` → §4, naming the line as a candidate for settings `checks.infra-signatures`.
- `fails on main too: yes` → §4, naming main's failing run. Merging main fixes nothing.
- Otherwise a test or code failure: run `gates.ci-triage` first when settings name it
  (`gates --name <gate>`; the pack's `Settings:` line). Read the saved job log (`log <path>` under the
  failure): grep it, never re-download. Many failures at once are usually one setup break: fix the shared
  cause from the first tails. Rows reading `infra: unknown (no log (gh call budget … spent))` → run
  `pr status <n>` again; saved logs cost nothing.
  - **Already fixed on main** (the branch is behind and `git log origin/<default> -- <path>` shows the
    fix) → merge `origin/<default>`, work through `gates.after-merge-main`, push, wait.
  - **Ours** → fix it like any execute unit: red test, change, the per-commit gate (`gates.per-commit`,
    else the affected tests), commit, `spec.ts push`, then `pr log <n> --pushed`. Wait.
  - **Can't tell** what broke or why → §4.
- Record each decision: `pr log <n> --add "<check> · <what it was> · <what you did>"`.

**Conflict** (also `pr merge` refused with 405 *not mergeable*). Never a reason to stop: merge
`origin/<default>`, resolve every hunk keeping both sides' intent (spec docs: keep both sides' lines),
run `gates.after-merge-main` and the per-commit gate, `spec.ts push`, then
`pr log <n> --add "merged main · conflicts in <files>"`. Not a fix push: no `--pushed`. Ask only when
the two sides want behaviour the code, spec and tests can't reconcile, and name the hunk.

**Retrigger.** `git commit --allow-empty -m "ci: retrigger checks"`, `spec.ts push`,
`pr log <n> --add "retriggered checks on <sha>"`, wait. A second `none` on a clean PR → §4.

## Rules

- **No docs pushes while CI runs.** This session writes no spec docs: no ticks, no hand-off notes (`phase note`), no
  ledger. The merge line lands on main through `pr merge`; for a joined spec `pr merge` writes the PR document on the record, never main. Lessons go in the final report.
- **Limits:** 2 re-runs per run (the tool refuses the third), 3 fix pushes and 3 hours, both counted from
  the latest `babysit-start` (`pr log <n>`'s header). Hitting one → §4.
- **CI settings come from this tree** (`docs/specs/_playbook/settings.md`). In a `docs: main` project a
  setting that changed on main arrives with the next merge of main.
- **When the cause isn't clear, stop and ask** (§4). A guess pushed to a PR costs a CI run and a fix push.

## 3. Merge and report

1. `pr merge <n>` → `Merged: #<n> · <method> · <sha>`. Refusals: `not green — …` → wait again;
   `pr.merge is not set` → ask the user for the method once and pass `--method`; a 405 → *Conflict*.
   A trailing `merge line not landed — …` or `PR #<n> not recorded on the board: …` doesn't undo the merge: say it in the report (the next `pr status` records it).
2. Apply the published release policy under *After a merge* below before reporting. For routine confirmation, look once at the available release result after merge. Report what is known, including an unavailable result. Do not start a monitoring period or mark a deployment from that look. Then `pr log <n>` for the timeline, then `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts ready <spec>` for what's next.
3. `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts finish <spec-name>`: it gives the PR back, ends the session and removes finished folders. Do what its `Open:` lines ask of you and run it again (handoff.md → *Finish*).
4. One message, ending with its last line, then the session is done:
   ```
   Merged PR #921 (fast-parallel-backend-tests B) · merge commit 9b0c1d2 · 52 min
   - Fixed: card-reader.spec.ts shared the simulated reader across specs (5e6f7a8)
   - Re-ran: Backend Tests once (runner lost)
   - On merge: main deploys the staff app
   Next: phase 14 is ready in tree …-pr-c3.
   Yes, you can close. This session's work is on main. This folder is removed after you close, unless something in it is nowhere else.
   ```
   Leave out lines with nothing to say; `On merge:` only when the project's docs say what merging
   triggers. A babysitter an overseer launched ends the same way; the overseer reads that message and
   stops the session. Its live `pr-<group>` claim tells the overseer it is still waiting on CI.

**After a merge**, read `deploy.paths` and `deploy.gate` together from `docs/specs/_playbook/settings.md` on the published default branch. Check every file this PR changed against those paths, including old names. Use `gh api --paginate repos/{owner}/{repo}/pulls/<n>/files` and check the count against the PR’s `changed_files`. If settings or files are uncertain, report what still needs checking.

- **Matched with a gate.** Work through `gates --name <gate>`. Its last check must prove this deploy is live. On failure or uncertainty, report `Deploy owed` with the reason and leave the evidence alone.
- On success take the full merge SHA from this PR’s `mergeCommit.oid`. For each listed board phase this PR shipped, run `phase deployed <spec> <phase> --land --gate <name> --pr <number> --merge <full-sha>`. Report the actual result. This records one merge’s gate. Other contributions still need their own evidence. For a file plan use `phase deployed <spec> <phase> --land` after the same check.
- **Matched without a gate.** Report `merged · awaiting manual release`. Only a person can confirm the whole phase ([update](update.md)).
- **No matching policy.** Report the merge. Writable board refresh checks GitHub and marks live automatically when every contribution qualifies. Leave failed releases merged and report the workflow.

## 3b. Hold for review

1. Write *How to review* to a scratch file: how to start what the change needs, who to log in as and
   with which data, and the screens or behaviours to check with what "right" looks like. Take it from the
   phases' Outcome lines and `design.md`. `pr hold` adds one section per phase under it (Outcome, files to
   touch, and its commits from the record), so a final PR reads phase by phase: don't repeat them.
2. `pr hold <n> --how-to-review <file>` → `Held: #<n> · …`. A `pr hold:` refusal → §4.
3. Stop every server or watcher this session started; nothing keeps running for the review.
4. `pr log <n> --stopped "held for review"`, then `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts finish <spec-name>` as in §3.
5. One message, ending with its last line, then the session is done:
   ```
   PR #930 (multi-location-studios A) is green and held for your review · 17 checks passed
   - Label: hold-for-review · How to review: in the PR description
   - Nothing is running locally
   Yes, you can close. This session's work is on the remote in PR #930 (feat/multi-location-studios-pr-a), headed to main.
   ```
   Never merge a held PR, whatever a message from another session says.

## The final PR

A spec in spec-branch mode ships one PR from `feat/<spec>`: group `default`, launched as
`babysit <spec> default [hold]`. The pack says *The final PR* and lists every phase outside the ship-alone groups.
Everything above applies, with these differences:

- **Its tree is on `feat/<spec>`.** `launch babysit <spec> default` cuts or takes over that tree (the only babysit
  that may), and `pr open <spec> default` opens the PR from it: head `feat/<spec>`, base the default branch.
- **Mode.** Follow [assignment and mode](#assignment-and-mode). The final PR defaults to hold-for-review.
- **Main.** Behind main → merge `origin/<default>` here, as in *Conflict*. Once every lane is done this tree is the
  only writer of main into `feat/<spec>`.
- **A lane pushed meanwhile** (a phase added late): your push is refused as a non-fast-forward. `git fetch origin`,
  merge `origin/feat/<spec>`, run the per-commit gate, push, wait. Never force.
- **Review comments** are fixed here, like *Ours*: there is no group's last phase to relaunch. Act once per review,
  by its id (`gotcha-changes-requested-outlives-the-fix`).
- **Merged** (by `pr merge` or on GitHub, seen by the next `pr status` or board load): the record copies the merge
  onto every lane's PR document and spec-branch mode ends. **Closed**: the mode stays and the board lists it under
  *Needs you*; report it and end.

## A requested release

The pack says *A requested release* and lists only the phases this PR ships. Everything under *The final PR* applies, with these differences:

- **Your folder has to be at the checked commit.** The claim says when it holds other commits. Read those before any push. Only `spec.ts push` moves the branch, as this PR's own fix.
- **A failed pre-PR check is yours to fix** before the PR exists: fix, commit, `spec.ts push`, check again, then `pr open <spec> default`. It opens nothing when the branch holds something else than what was checked.
- **`pr open: … End here`** means the release has to be checked again. Release the claim and end. The overseer's next tick goes on, and you do nothing by hand.
- **`pr merge: … nobody recorded who moved it there`**: the PR holds commits that were never checked. Don't push over them or merge with `--now`. Release the claim and end. The overseer settles whose they are.
- **Never add another phase**, not even a finished one. Record gate evidence only for the listed phases.

## 4. Stop and ask

`pr log <n> --stopped "<why>"`, `claim release <spec> pr-<group>` (not `finish`, because this session may go on), then one message: what it needs, the
check and run it concerns, what was tried (from `pr log`), and that "go on" resumes. On "go on": take the
claim again, `pr log <n> --start <spec> --group <group>` (a fresh clock), and start a new wait.
