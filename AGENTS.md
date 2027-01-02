# AGENTS.md

This file provides guidance to coding agents, including Claude Code (claude.ai/code) and Codex, when working with code in this repository. It is the only project instruction file. Edit this one.

## What this is

A Claude Code and Codex plugin for spec-driven development. Its product is two things that ship together: Markdown that agents follow (`skills/`, `agents/`) and the Bun/TypeScript tools that Markdown calls (`skills/spec/tools/`). Agents run the tools. Anton never types them, so don't add commands or chores for him.

Installed copies run in every project that uses the plugin, CRM included. The plugin knows nothing about any project's domain. Project rules live in that project's `docs/specs/_playbook/`.

## Commands

Use Bun 1.5.0. Run `bun install` once in each new worktree. There is no build step.

```bash
bun test ./skills/spec/tools/tests/ready.test.ts            # one test file
bun test ./skills/spec/tools/tests/ready.test.ts -t "name"  # one test
bun run verify                                              # the gate: types, lint, unused code, startup, tests tied to your changes
bun check --incremental                                     # types only
bun lint                                                    # lint only
bun run unused                                              # production files, exports and types nothing uses
bun skills/spec/tools/spec.ts <command>                     # try a tool from this branch, it keeps off real work
bun scripts/version.ts --set <version>                      # set all three version declarations
```

`test`, `check` and `lint` are Bun's built-in tools. Leave those script names unused in `package.json`.

## Verification: `bun run verify`, then ship

- **After every edit** the project Claude and Codex hooks lint the changed JavaScript and TypeScript files together, including scripts and tests. For shell edits or when hooks are unavailable or untrusted, run `bun lint --no-script -- ./path/to/file.ts ./other.ts` directly after the edit with only the affected destinations. Use the new name after a move, omit deletions and never autofix. Fix issues introduced by the edit before continuing.
- **While editing** run the one unit test file for the behavior you changed.
- **Before handoff or a PR:** run `bun run verify` once. It aims for under ten seconds.
- **When it passes, you are done.** Commit, push and move on. Rerun it only if the code changed.
- **Skip everything else** unless Anton or the phase asks for it by name: the full suite, `test:fast`, real Git sweeps, repeated runs to look for flakes, timings, benchmarks and comparisons with `main`.
- **It names unused code:** delete it. A new entry file or hook goes in `knip.jsonc` and in `REQUIRED` in `runtime/package/candidate.ts`.
- **A test fails that you didn't cause:** rerun that one test alone, once. If it still fails, check that one test on `main`. If it fails there too, say so and move on.
- **A real Git test is named by the phase:** run that file, three files at most. `bun test` refuses more.

Details are in [the project gates](docs/specs/_playbook/gates.md). When this plugin runs in another project, follow that project's checks.

## How the pieces fit

**From a request to a tool.** `skills/spec/SKILL.md` picks a mode and loads its file (`prep.md`, `create.md`, `execute.md`, `handoff.md` and so on). The mode file tells the agent which `spec.ts` command to run. The `skills/spec-*` folders are only short aliases that route to the main skill.

**Two entries, shared rules.** Claude uses `tools/spec.ts`, whose command table is `COMMANDS` in `dispatch.ts`. Codex uses `tools/codex.ts`, which says who asks and then runs the same table (`runForSession`). Host-specific code stays in `runtime/claude/` and `runtime/codex/`. Put new rules in the shared folders. `runtime-boundaries.test.ts` fails when shared code reaches a host adapter.

**Where a worker runs.** `hostKey` (`crew/rules/crews.ts`) identifies Claude or Codex running locally or in the cloud. What the crew does by place is a row in `crew/host-traits.ts`, a question to the host, or a `switch` without a `default`. `host-decisions.test.ts` refuses `host === "claude"`, because it compiles with a new place and guesses.

**Who may import whom.** `runtime-boundaries.test.ts` checks this for every folder, new ones too. Shared launch code has no host adapter exceptions.

| Code | Never imports |
| --- | --- |
| `hub/` | Anything but `core/`, and there no Git. Only `hub/open.ts` opens SQLite |
| Rules (`rules/`, `rules.ts`, `*-rules.ts`) | Files, Git, processes, a host. Time and random ids are passed in |
| The hub's stores and `sync/` | A host adapter. Stores no Git, `sync/` no `commands/` |
| Every other folder | `commands/`, `hooks/`, a host adapter |

**Module boundaries.** Bun checks direct imports in `bunfig.toml`. The public files for each workflow are its zone’s `except` list. The runtime and module boundary tests follow helpers and enforce the same entry points in new folders. Keep these responsibilities separate.

| Responsibility | Existing modules | Direction |
| --- | --- | --- |
| Domain | Rules above, `core/phase-edges`, `plan/docs/{new-tasks,preferred-groups}`, `plan/revision/approvals` | Decide from facts. No editors, launchers, storage or clock. `plan/ops` owns plan edits. |
| Workflows | `plan/revision`, `crew/actions`, `pr/actions` | Use rules and supplied capabilities. Compose distinct workflows at the entry. History and priority are shared document and scheduling queries. |
| Infrastructure | `record`, `sync`, `hub`, Git runners and host adapters | Own storage, Git, SQL and host operations. Keep clone-only reads in checkout diagnostics. |
| Interface | Commands, hooks and renderers | Assemble capabilities and explain outcomes. Keep presentation out of authorization and identity. |

**Where state lives.** Git is the database, so the plugin works in any repository without a server.

| State | Home |
| --- | --- |
| Spec documents | `docs/specs/<spec>/`, ordinary files |
| Plans, cards, questions and sessions for specs on the board | JSON on `refs/spec-board/record` at origin, a ref that is not a branch (`record/`, `plan/docs/`) |
| Claims on phases | The hub decides for this computer at once (`claims/unsent-claims.ts`), and `sync/send-claims.ts` brings the claim to a ref on origin. Between computers the first one there keeps the phase. `claims` mirrors origin, `unsent_claims` has the rest, and everybody reads both as `claims_now` or through `claims/on-this-computer.ts`. Nothing about an unsent claim stands in another table, because older versions act on those. Only cloud starts claim on origin first |
| Crews, their workers, the six slots, the line for them and questions that are on no board, for every project on this machine | The hub, `~/.spec-driven/hub.sqlite` (`hub/`). Only here: `crew/crew-store.ts` and `crew/run-notes.ts` read and write it |
| What a person told a crew, which sessions ran it, and how far each of their chats was dealt with | The hub (`crew/overseer/instruction-store.ts`). Triggers on `runs` write who ran it, also for older versions. The messages stay in their chats and are read there (`runtime/overseer-chat.ts`) |
| What the remote last said about each project (board documents, claims, main and its spec documents, open PRs, its branches and copies of unsaved work), what each folder holds, and what changed | The hub too. Whoever waits keeps it current, and commands, prompts and session starts begin a look behind them (`sync/look-soon.ts`). The board, plans and waits read it. Releases and record writes still ask the remote. Closing a session never does |
| What the last settle of each project saw, what Git could not tell it, and for which read of the PRs one was started | The hub (`sync/judged-projects.ts`). A round starts a settle only when something it judges by moved, or when the last settle asked for another look (`sync/settle-ending.ts`), a day later at most. Specs it could not check are there too, with their next try and what people heard of it (`sync/stuck-specs.ts`) |
| What Git said about commits and can't take back, for all clones and versions: what is in what, what a commit changed. An answer that read main stands with that main. "Unknown" is never there | The hub, in `git_answers` (`plan/git-answer-store.ts`, and `plan/git-answer-rules.ts` says what may be kept). `plan/git-answers.ts` owns them: it looks there and then asks Git. A board load reads them without a Git (`board/seen-merges.ts`). On a board a merge that no settle looked at is owed, never unproven |
| Which session follows which spec, and what it last heard of it | The hub (`sessions/listeners.ts`). The news hooks compare it with the board (`sessions/news-rules.ts`) |
| What sessions that closed still have on the remote: phases they gave back and their document on the board | The hub (`sessions/closings.ts`). Closing only notes it. The sender gives it back, after everything the session saved (`sync/give-back.ts`) |
| How far publishing a branch's documents got | The hub (`publish/publications.ts`) |
| Board changes of this computer that are not sent yet | The hub (`record/unsent.ts`). Commands save them through `record/changes-here.ts`, and `sync/sender-main.ts` sends them |
| Hand-off notes that lost to a newer one, whole | The hub (`record/displaced.ts`). `sync/note-stands.ts` decides by the note an edit was made on (`plan/ops/note-baseline.ts`), never by the clock. `record status` prints them |
| What versions up to 2.101 kept in `spec-board/` | Files, brought into the hub once by the first changing command (`crew/move/`, `old-files/`) and kept in `spec-board/moved-to-hub/`. Nothing else reads them |
| Worker briefs and caches | `spec-board/` in the Git common directory, shared by all worktrees of a clone |

A spec's plan is either in files or on the board (*joined*). Code that reads or writes plans must handle both. Reads go through `plan/`. Specs themselves are read with `mainline/load-specs.ts`: main from the hub, with the files edited in this checkout laid over it.

**Changing commands pass a guard, not a lock.** `runtime/write-guard.ts` stops one when a newer plugin has used the hub (`olderThanHub` in `hub/open.ts`) or when its session lost the work, and lets reads through. A new read-only command must be listed in its `onlyLooks` function. Commands run side by side, so a rule that needs one at a time belongs in a hub transaction or a hub lease (`hub/lease.ts`). Only the moves out of old files still take the lock file older versions stop at (`old-files/older-writers.ts`).

**Git goes through a runner.** Code receives a `Runner` (`core/run.ts`) instead of starting processes, and tests pass a stub or a fake. The fakes for the record and claims are `tests/fake-record.ts`, `tests/fake-ref.ts` and `tests/fake-remote.ts`. Keep decisions in pure functions like `advanceQueue` in `crew/rules/slot-queue.ts`, so they can be tested without Git.

**One way out.** A command reads from the hub (`readPlansAt`, `readShared`), saves through `recordPortsOf` and waits for nobody. Each entry of `COMMANDS` says what it `needs`: `none`, `hub`, or `fresh` when it starts, takes or ships something. Only `fresh` waits for GitHub (`sync/bring-up-to-date.ts`). The background sync talks to GitHub. A `Git` (`core/git.ts`) takes only words that stay in this clone, by its type. What has to stay live asks for `remoteGit` or `networkGit` (`core/remote-git.ts`), best in `sync/`, `publish/` or a host adapter. Some rules serve a start and a preview. Their caller says where origin's branches are read: `listedTips` from the hub, `askedTips` from origin. The lint rule `lint/one-way-out.ts` refuses remote Git, `gh`, new processes and the helpers that go out for others (`pinDefault`, `boardBase` and so on) everywhere else, and `one-way-out.test.ts` follows a command through its helpers. `lint/exceptions.json` lists what still goes around it, with exact numbers, a kind and a reason. When you remove one, lower the number. Add one only for work that has to be live. A new helper that goes out needs its name in the rule.

**One place asks Git whether work merged.** `plan/git-answers.ts` does, and keeps the answer. The background settle reads it through `plan/spec-evidence.ts`, commands through `gitMergeEvidence`. The lint rule `lint/merge-questions.ts` refuses a new file that asks by itself. `lint/merge-questions.json` lists who may, each with its question. `core/`, `publish/` and `record/` may ask about commits of their own.

**The plan of a board write asks nothing.** It runs again with each race it loses, so read Git before `writeRecord`. A plan whose evidence asks is an `AskingPlan`, and no write takes it. A Git inside one is refused by `lint/retried-plans.ts`. A command that somebody waits for uses `forSomebodyWaiting` and stands in `lint/retried-plans.json` with its number and reason. Lower the number when one goes. Both rules are there because of 2026-12-31, when a settle with nothing to do started 141 Git processes, again and again.

**Verification always runs the architecture tests.** The final set in `scripts/phase-tests.ts` includes module, runtime, host and contributor checks alongside the simulator, even for a configuration change. CI uses the same verify step. Normal lint checks production switches and promises. The project hooks run the direct rules without type analysis.

**Crew rules are tried in random orders.** `tests/simulator/` plays crews with crashes, lost answers and takeovers against `crew/rules/` and `crew/actions/`, two people who save, send and claim (`two-people.test.ts`), and sessions that are told news (`news.test.ts`). `verify` always runs it. When you change a rule there, break it on purpose once and see that the simulator notices.

**Real Git tests** are named `*.git.test.ts` and listed in `tests/real-git/allowlist.ts`. Use one only when the code under test runs Git itself.

## Things that will surprise you

- **`/spec` runs the installed release, not your branch.** When your branch changes a rule you are about to follow, read the branch's file.
- **Tools that run from a source checkout keep off real work.** They have a hub of their own, and in a project with a remote on a network they push nothing, remove no folder and move no old files, also when `SPEC_HUB` names another hub (`core/off-limits.ts`). To see them do that, use a clone whose `origin` is a folder on this computer.
- **`spec.ts` exits 0 even when it refuses.** Read the last line. Never chain a dependent step with `&&`.
- **Installed sessions of different versions share the same state.** A change to a stored format must stay safe for older versions still running.
- **`findProjectDir` is not the Git root.** Use `gitRoot` for any path handed to Git.
- **Mode files are checked by tests.** Every `spec.ts` command they name must exist, and some wording is pinned.

Read `docs/specs/_ledger/` for more lessons like these. Search it by the file you are editing.

## Working on specs here

This repo is developed with its own plugin. Specs are in `docs/specs/`, project settings and gates in `docs/specs/_playbook/`. Spec documents land on `main`. PRs open ready and are squash-merged, one release per PR. Bump the version in the PR that ships.

## Engineering judgment

### Start with the intended outcome

Understand what Anton wants to accomplish and how he actually uses the plugin. Investigate the existing workflow before designing changes. Explain decisions in plain English using concrete examples.

### Challenge every safeguard

Before introducing a verification, restriction, approval or prerequisite, answer these questions.

- What concrete failure does this prevent?
- Has it actually happened, or is it hypothetical?
- What already protects against it?
- What happens when the safeguard itself fails?

Block only on a fact the tool observed directly, and say what clears it. Report a guess and carry on. A check that took renames for lost work stopped four releases in six days, and every one was a false alarm.

Prefer removing unnecessary complexity. A hypothetical edge case alone is insufficient justification for making the normal workflow harder.

### Design for recovery

Every reservation, lock and ownership restriction needs a reliable recovery path. A failed operation must leave the system usable. Recovery should happen automatically through the existing workflow wherever possible.

Preserve actual work, prevent conflicting writers and protect consequential operations. Keep ordinary local reads independent of external services.

### Preserve autonomy

The overseer owns routine decisions, coordination, recovery and continuation. Avoid introducing manual commands, additional approval turns or operational chores for Anton.

### Verify the real outcome

For a bug fix, reproduce the original failure and test the fix through the actual caller. Use the smallest run that shows the result. Check that stranded work can recover, competing work stays protected and retries cannot cause duplicates.

After an authorized release, verify installation and observe the original workflow succeeding in practice. A passing test suite alone does not establish successful recovery.

### Keep changes incremental

Prefer a focused correction over a new architecture or broad redesign. Investigate adjacent problems caused by the same underlying design mistake. Use real experience to guide subsequent improvements.
