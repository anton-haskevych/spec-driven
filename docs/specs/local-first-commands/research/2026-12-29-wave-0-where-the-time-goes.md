---
date: 2026-12-29
wave: 0
lens: inherited
slug: where-the-time-goes
brief: product-brief.md
---

# Recon Wave 0 — where the time goes

*Source of record — do not edit. Distilled into the spec by `/spec create`.*

Measured on one Mac with plugin 2.119.0 in a project with 70 worktrees, 551 spec folders and about 87,000 tracked files. Load average was 11 to 65, so single runs vary. Paths are relative to `skills/spec/tools/`.

## Verified
- **One plan change is about 122 s:** show 35 s, preview 35 s, save 17 s (a failed save), show again 35 s. The total is a sum, not one timed run.
- **Preview trace:** 65 merge-base calls 1.1 s, 67 `git status` calls over all worktrees 29.4 s, one claims read from origin 1.6 s.
- **Save trace:** three `ls-remote` calls 2.8 s, 23 temporary claim commits 0.7 s, push stopped at 10 s, one more `ls-remote` 0.7 s. Git LFS made one request per pushed ref: 2 refs 1.7 s, 25 refs 9.5 s. #195 (2.119.1) gives that push the longer limit. It does not make it faster.
- **A named look skips the folder memory.** `scanListedWorkspaces` in `workspaces/scan.ts` with `names` checks every worktree. The full board uses `changedSince` and `turnsNow` in `workspaces/folder-rules.ts`, a few per look.
- **The wildcard is costly.** `specPaths` in `workspaces/folders.ts` adds `:(top,glob)*/docs/specs/<name>/**`. One status: about 1.8 to 2.1 s with it, about 0.05 s without. Nested spec roots exist (869 files), so it cannot simply be dropped.
- **`context list`** took 34 s, and with `--local` 20.6 s and about 13 s. In the last: 70 one-by-one ancestry checks 2 s wall, 26 `git status` calls 11 s wall.
- **Ancestry can be asked at once.** 68 heads against one main: 7.9 s one by one, 0.17 s with one `rev-list <heads> --not <main>`, same 45 merged heads.
- **`context status <spec>`** took 1.3 to 2.5 s, once 12 s (unexplained). In a 2.5 s profile, loading all specs (`graph/nodes.ts`, `core/spec-state.ts`) was 0.92 s and starting processes 0.62 s, including 17 `remote get-url origin` calls.
- **Medians from recent sessions, small samples, may include other work in the call:** `ready` 116 s (n=4), `plan apply` 83 s (n=4), `trees` 25 s (n=6), `card` 0.8 s.
- **Hub floor:** a query under 1 ms, tool startup about 0.09 s.

## Reuse
- `record/changes-here.ts`, `sync/sender.ts`: local save and background delivery. Used by ticks, notes, fields and cards. Plan revision and plan apply go around them.
- `sync/bring-up-to-date.ts`, `sync/keep-current.ts`: refresh of the hub, run in the foreground before a command.
- `sync/cloud-tips.ts`: what cloud workers pushed, in the hub.
- `core/run.ts`: the runner nearly all Git and GitHub calls use. `core/off-limits.ts` already refuses some calls there.
- `bunfig.toml` bans direct Git in named folders only. `tests/module-boundaries.test.ts` finds what is reached through helpers.

## Agreed with Anton, 2026-12-29
- The team may see changes two or three minutes late.
- Keep: worktree facts from the hub, plan changes saved locally first, a local-only runner for commands and a remote one for sync. Claims, cloud starts, merges and releases stay live.
- Cut: a local server, a full copy of GitHub. Later: faster code pushes.
- Enforce: Git and GitHub banned outside adapters by default, no reach through helpers, a test that compares the work done at 3 and at 300 worktrees and specs, and a list of exceptions that only gets shorter.

## Still open
- What `ready`, `plan apply` and `trees` spend their time on (not traced).
- How an edit in another worktree reaches the hub without a scan.
- What replaces the temporary claims that stop someone taking a phase while its plan changes.
- How a plan change that also creates files is delivered in the background.
- Whether every cloud start sends unsent board changes first.
- What sessions on older plugin versions do with a new kind of saved change.
