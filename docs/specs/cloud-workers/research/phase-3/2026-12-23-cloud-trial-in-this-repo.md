---
date: 2026-12-23
phase: 3
slug: cloud-trial-in-this-repo
---

# A first cloud worker, on this repo

*Source of record, do not edit. One cloud session, started by hand on December 23 at 23:18 with a brief written from `technical.md` →
Commit notes. A pretend phase 9z with three tasks and one question, on 2.105.0. Branch `cloud/cloud-workers-probe-7c1e40ab`.*

This repo needs only Bun, so it can be tried here without the CRM machine setup.

## What happened

| Time | What |
|---|---|
| 23:18:00 | `claude --cloud "<brief>"` from a script that gives it a terminal. The session id was there after 5 s |
| 23:18:22 | first commit, empty, with `Spec-Session`. Seen here at 23:18:29 |
| 23:18:43 | task 1: Bun 1.5.0 and `bun install`, about 2 s together |
| 23:19:02 | task 2: `bun run verify` in 5.7 s and the crew simulator in 3.9 s, both green |
| 23:19:04 | parked, with a question and a recommended answer |
| 23:19:20 | answered with `claude -p "Message 1 …" --cloud <id>` |
| 23:19:46 | task 3, with `Spec-Ack: 1` on the same commit |
| 23:19:47 | done, with the result lines of the checks |

`readCloudBranch` and `readReport` of phase 2 read this branch right: parked at 5810e77 with two tasks, done at bd9204f with three, message
1 confirmed, no problems.

## The open questions

- **Which branch can it push?** The `cloud/…` branch we name, although its own setup names a `claude/…` one.
- **Can it read its own id?** Yes, in `CLAUDE_CODE_REMOTE_SESSION_ID`, but as `cse_<x>`. The start prints `session_<x>` with the same `<x>`,
  and the message went to that form. Whether `cse_<x>` is accepted too was not tried.
- **Which notes did it forget?** None in six commits. Claude adds a `Claude-Session:` line to the same paragraph, which does no harm.
- **What did its brief lack?** Nothing for this small phase. The `/spec` skills are not there: the brief carries what the worker needs, or
  names the file in the checkout.

## Also found

- A push to `refs/spec-claims/…` is refused with HTTP 403, and its last line still says `Everything up-to-date`. Read the exit code.
- `gh pr list` and `gh auth status` fail, `gh api repos/…` works. `git fetch origin refs/spec-board/record` works.
- The machine: 4 cores, 15 GiB, Bun 1.4.5. Each new session installs Bun 1.5.0 and the packages again.

## Not tried

A phase that changes code, a merge of the shared branch, a lost message, a silent worker, a stop, a closed Mac session, several workers at
once, and what a phase costs from the weekly limit.
