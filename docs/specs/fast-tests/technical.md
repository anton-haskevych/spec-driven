# Fast tests · implementation contracts

Paths start at `skills/spec/tools/` unless marked as repo paths. The [December inventory](research/2026-12-14-test-costs.md) is a starting point. Rebuild it on the implementation base. PRs #48 and #85 shipped the implementation batches. This document records their design contracts. For current behavior, limitations and outstanding measurement see the [phase 9 handoff](in-flight/phase-9.md).

## 1. Lock and checklist

Extend `tests/real-git/` and the existing `tests/real-git-allowlist.test.ts`. Use the pinned development dependency `@ast-grep/napi` for syntax, the Bun import scanner for runtime dependencies and the existing PATH tripwire for actual Git. Keep the suffix, exact file inventory, nonempty reasons, helper checks and shrinking `REAL_GIT_CAP` in `allowlist.ts`. The site lock now detects additional setup inside an exempt file. Keep the remaining file-level checks until equivalent coverage is demonstrated.

### What to scan

Use the existing collection rules under `skills/`. Include helper modules, executable test fixtures and subprocess entry points even when they are excluded from Bun collection. Preserve frozen historical input under `tests/fixtures/runtime-2.51.0/`. Follow aliases, linked helpers and reverse imports for affected tests. Respect the correct language loader, shebangs, type-only imports and cycles. Parse an affected file once per scan. A parse gap must be visible and cannot silently clear debt.

| Pattern | Initial policy | December sample |
| --- | --- | ---: |
| Repo creation outside `beforeAll`, including collection, hooks and helpers | Lock at the consuming scope. Extend `repo-builds.ts`. | 211 |
| Other named repo builders in Git files or helpers | Lock additional sites, avoid double-counting the same build. | 103 + 9 |
| `inspectCandidate` and `copyCandidateFiles` calls | Lock new full inspections and copies. Review what actually requires package bytes. | 126 + 56 |
| Direct child launches and `checkInstalledRestart` | Lock new process and installation setup. Identify the CLI or restart behavior. | 109 + 30 |
| Long literal sleeps, known delayed responses, direct only/skip/todo and parser gaps | Lock deterministic matches. Ignore a zero-delay yield. | 5 + 0 + 1 |
| Known test-only launch calls | Lock `numberedApproval` and `inspectNumberedPair` while retiring the protocol. | 3 |
| Nearby parameter tables, worker setup, trial or staged routes, other waits, repeated path resolution | Review leads. Trace actual invocations and product intent. | 104 + 36 + 2 + 10 + 5 |

Calibrate against the 653 locked occurrences (649 keys) and 157 review leads. These numbers are observations, never target counts. Test both positive and near-miss examples including wrappers, computed access and fixture strings. If an ambiguous form cannot be resolved, report the limitation and use runtime evidence. Retain a recognizable boundary check after retiring obsolete names.

### Lock contract

Keep one versioned, deterministically sorted `test-debt.lock.json` under `tests/real-git/`. Use a multiset keyed by rule, repo-relative path, enclosing test or named helper and normalized operation. Fingerprint selected semantics, including the relevant callee, arguments and loop scope. Ignore line numbers, formatting, comments, unrelated callback bodies and timestamps. Count duplicate occurrences. Display readable context separately. Track newly added calls to expensive helpers, even when the helper itself is unchanged.

- Let **B** be the lock from the trusted target revision, **L** the proposed lock and **S** the current scan. Compare every key in the union, treating absence as zero. Require `S = L` and `L ≤ B` per key. Moving allowance between files or tests cannot satisfy this condition.
- On first adoption, scan the unchanged target tree with the proposed rules and review its inventory. Compare the candidate with that result. Future CI obtains B from the actual PR target or the preceding trusted revision on a push. A missing base, invalid schema or unreadable scope must be reported, never treated as permission to reset.
- Pruning emits only the reduction explained by the scan. Do not silently rewrite the lock during checks. An identity rename or new legitimate integration boundary needs an explicit reviewed mapping or exception with the failure it protects. Review scanner and baseline changes separately from automatic pruning. A PR cannot approve its own growth by editing a count.
- Test a new site in an exempt file, another identical call, a deletion plus unrelated addition, a count-only increase, a hidden live finding, a stale entry, a harmless edit and a legitimate removal. Prove previously guarded cases still fail after retiring any file-wide exception.

### Agent view

Generate the queue from the same scan and current measurements. Keep review decisions outside the lock. Use the existing phase task and handoff records for durable decisions. Preserve notes and checked items for unchanged identities on regeneration, map removals to evidence and show new sites as open. Equal occurrences share a count. Never discard a note on an ambiguous remap.

Each row needs an ID, rule, path and line, caller, affected tests, measured cost and scope, confidence, risk, disposition, surviving protection and before/after evidence. Group by shared transformation. Show the smallest useful batch first. Distinguish a measured case from a whole-file upper bound. Keep unmeasured helpers visible. Never multiply a file's duration by its finding count.

Integrate changed-file and affected-caller checks into normal local automation. Fall back to a full comparison for scanner, configuration or dependency changes and when the affected set is unknown. Run a full comparison before the expensive CI suite. Keep the generated view out of shipped assets and ordinary session context. Avoid a second full scan in the fast suite. No additional user command.

## 2. Measurement

| Surface | Run | Reference and acceptance |
| --- | --- | --- |
| Local fast | `bun run test:fast` with Git tripwire | 143.81s → ≤1.44s |
| Local full | `bun test` including real Git | Capture a comparable baseline in 3b and report elapsed time and ratio in 9 |
| CI full | Existing comprehensive `bun test` step | 5,799.86s → ≤58s |
| Types | `bun check` | Clean on the complete project |

Use wall time for end-to-end comparisons. Record revision, platform, Bun version, command, filters, run count, load, warm or cold state, test discovery, pass/fail/skip and retries. Keep diagnostic instrumentation separate from acceptance. Record median and range for repeated comparisons. Use existing CI logs and normal runs where available. Record uncertainty when runs are sparse. Compare a matched implementation base as well as the fixed historical reference. A missing baseline or failing run is not proof of success.

Extract group and case times from normal output or JUnit. Exclude summary duplicates, keep unassigned gaps separate and reconcile counts against Bun's summary. Profiling should include direct Git launches, other child processes, package inspections, copies and fixture setup. Overlapping intervals count once for wall time. Keep aggregate runner time and total gate time visible. Flag changes in invocation counts and cases over 100ms for review. Do not enforce a hard timing cutoff for individual cases.

If work moves between groups or runs concurrently, show what work was removed. No credit for disabled cases, selection, retries, relaxed assertions, deferred checks or additional hardware. For retained real workflows, instrument actual CLI children as well as the parent. The original runner-only trace misses some direct launches.

## 3. Fakes and the contract suite

The existing `RefPort`, `RecordPort`, `RecordReadPort` and `RemotePort` represent distinct effects. Reuse `tests/fake-ref.ts`, `tests/fake-record.ts` and `tests/fake-remote.ts`. Keep the three shared contracts exercised by `tests/fake-record.test.ts` and the real record-ref and claims-remote suites. Extend both sides for new behavior a migration depends on.

Preserve create-only writes, lease refusal after a race, deletion, offline and busy results, non-ASCII blobs, missing blobs, batch reads and pruning. Use linked record read/write state. A push moves the tracking tip, an absent fetch clears it and fetched state survives a new reader. Use independent expected data. A missing origin returns no port. Never turn an unexpected call into an answer that silently selects a fallback.

## 4. Command seam

Phase 3 introduced `recordPorts` on `GitSeams`. Use `seamsOf` and existing optional dependencies with system defaults. `recordPortsOf` never looks up the default branch. Preserve origin-only operation for session end, sync, export and join from a tree. Preserve read fetch limits.

Phase 3a follows 3g. Treat the November trace below as historical. It covers the earlier suite and excludes test setup. Re-trace the actual surviving call before proposing any of these changes.

| Candidate | Trace first | Constraint |
| --- | --- | --- |
| Mainline and board input | `board/load.ts` through `BoardRunners`, including synced PR docs | Use the current record port when adequate. Preserve worktree changes. |
| Claims remote | `claims/held.ts`, `commands/claim.ts` and claim-push | Prove the holder, branch push and remote effect where relevant. |
| Land | `core/land-spec-field.ts`, deployed, focus, banner, join-tidy and PR merge | Route through actual deps. Fake main must stay distinct from checkout. |
| Board base | Plan, session, join, card landing | Preserve reads of settings at the published tip. |

### The trace (phase 3, 2026-11-13)

Each phase 4–8 target file ran once with `systemRunner`/`systemAsyncRunner` wrapped in a recorder (a `--preload`
that logs argv plus the calling function from the stack); calls made by the test's own repo setup are left out. Every
git argv falls in one group, marked **seam** (behind `GitSeams`) or **stub** (answered by `gitStub` or its `answers`).

| Group | Mark | Argv (normalized) |
|---|---|---|
| `recordPorts` | seam, phase 3 | `remote get-url origin`; `fetch -q --no-tags origin +refs/spec-board/record:refs/spec-board-remote/record`; `ls-remote --exit-code origin refs/spec-board/record`; `rev-parse --verify -q refs/spec-board-remote/record`; `update-ref [-d] refs/spec-board-remote/record`; `ls-tree -r -z`; `cat-file blob` / `--batch`; `hash-object -w --stdin-paths`; commitOnto's `read-tree`, `update-index -z --index-info`, `write-tree`, `commit-tree … -m record: …`; `push --porcelain --no-verify --force-with-lease=refs/spec-board/record:…`; the read port's `--git-common-dir` (fetched stamp) |
| `land` | seam, 3a | `rev-parse --verify --quiet refs/remotes/origin/<b>^{commit}`, `hash-object -w --stdin`, commitOnto (non-record message), `push --porcelain --no-verify --force-with-lease=refs/heads/<b>:<sha>` |
| `boardBase` | seam, 3a | board-base's and upgrade-send's `rev-parse --verify --quiet refs/remotes/origin/<b>^{commit}`, pinDefault's `fetch -q origin <b>`, baseProject's `--git-common-dir` + `--show-prefix`, base-cache's `ls-tree -r --name-only -z` + `archive --format=tar` |
| `mainline` | seam, 3a | pinBase's `rev-parse … origin/<b>^{commit}`, `log -1 --format=%cI <sha>`, then the base-cache reads |
| `remote` | seam, 3a | claims remote port: `remote get-url origin` and the `refs/spec-claims/*` pushes and fetches |
| `commonDir`, `toplevel`, `defaultBranch`, `branch`, `head`, `ident`, `treeWork` | stub (named) | `rev-parse --path-format=absolute --git-common-dir`; `rev-parse --show-toplevel`; `symbolic-ref --short refs/remotes/origin/HEAD` (+ `gh repo view` fallback); `branch --show-current`, `symbolic-ref --short -q HEAD`; `rev-parse HEAD`; `var GIT_AUTHOR_IDENT` (plain and `-c user.useConfigOnly=true -c user.email=spec-driven@invalid`); `--no-optional-locks status --porcelain -z --untracked-files=normal`, `remote`, `rev-list --count HEAD --not --remotes` |
| `worktrees` | stub (`answers`) | `--no-optional-locks worktree list --porcelain`; `for-each-ref --format=%(refname:short) %(ahead-behind:<sha>) refs/heads`; workspaceSpecChanges' `diff --name-only -z` + `status --porcelain -z --untracked-files=all` (board load, join's readTreeCopies) |
| `holders` | stub (`answers`) | join-tidy's tidyHolders: `diff --name-only -z <sha>...HEAD`, `status … --untracked-files=all`, `fetch -q --prune origin +refs/heads/feat/<spec>*:…`, `for-each-ref refs/remotes/origin/feat/<spec>*` |
| `push` | stub (`answers`) | publish/push.ts: `symbolic-ref --short -q HEAD`, `rev-parse --verify -q refs/remotes/origin/<b>`, `rev-parse --abbrev-ref --symbolic-full-name @{u}`, `rev-list --count [--first-parent] …`, `fetch -q origin main`, `status --porcelain -z`, `push --porcelain [-u] [--no-verify] origin HEAD:refs/heads/<b>`; push-commit's `fetch`, `merge-base --is-ancestor`, `push` (record-tick, pr-open, publish-commands) |
| `originTip`, `check-attr`, crew and pr facts | stub (`answers`) | `rev-parse --verify --quiet refs/remotes/origin/main^{commit}` outside a seam (join-tidy, trees-prune); doctor's `check-attr merge -- …`; spec-file-check's `show HEAD:./CLAUDE.md`; crew close-out's `fetch -q origin <b>`, `rev-parse origin/<b>`, `log origin/<b> --since … --grep=^\[handoff\]`, `status --porcelain`; pr-log's `log -1 --format=%s`, `rev-parse --short=7 HEAD` |
| mirror, trees, publish-docs | stays real (phases 6, 8, 7) | `archive --format=tar -o <path> <tip>` (record sync's local copy); `worktree add -q -b`, `worktree remove`, `branch -D`, `show-ref --verify`, `fetch -q origin <b>`, `merge-base --is-ancestor` (trees place / prune); `merge-tree --write-tree`, `push -q origin <sha>:refs/heads/main`, `merge -q --no-edit` (publish-docs) |

Per target file (a file's `recordPorts` may include its own seeding through `joinedRepo`; `gitStub` throws on
anything it isn't given, so each migration finds the exact list):

| Phase | Test file | Seams | `gitStub` (+ `answers`) | Real or open |
|---|---|---|---|---|
| 4 | board-command | recordPorts, boardBase, mainline, remote | commonDir, defaultBranch, ident, toplevel, worktrees | — |
| 4 | claim-command | recordPorts, boardBase, mainline, remote | commonDir, defaultBranch, head, ident, push, toplevel, worktrees | — |
| 4 | claims-live | — | commonDir | — |
| 5 | card-command | recordPorts, boardBase | check-attr, commonDir, defaultBranch, head, ident, toplevel, treeWork | — |
| 5 | card-load-command | recordPorts, boardBase | commonDir, defaultBranch, head, ident, toplevel, treeWork | — |
| 5 | plan-command | recordPorts, boardBase | defaultBranch, head | — |
| 5 | question-command | recordPorts, boardBase | commonDir, defaultBranch, head, ident, toplevel, treeWork | — |
| 5 | record-plan-changes | recordPorts, boardBase | commonDir, defaultBranch, head, ident, toplevel, treeWork | mirror archive |
| 5 | session-command | recordPorts, boardBase | check-attr, commonDir, defaultBranch, head, ident, toplevel, treeWork | — |
| 5 | session-stamp-command | recordPorts, boardBase | commonDir, defaultBranch, head, ident, toplevel, treeWork | — |
| 5 | spec-field-commands | recordPorts, land, boardBase | commonDir, defaultBranch, head, ident, toplevel, treeWork | — |
| 6 | board-joined-golden | recordPorts, boardBase, mainline | commonDir, defaultBranch, ident, toplevel, worktrees | — |
| 6 | plan-changed-writes | recordPorts, boardBase | check-attr, commonDir, defaultBranch, head, ident, toplevel, treeWork | — |
| 6 | pr-status-command | recordPorts, boardBase | commonDir, defaultBranch, toplevel | — |
| 6 | record-command | recordPorts | commonDir | mirror archive |
| 6 | record-export | recordPorts, land, boardBase | commonDir, defaultBranch, holders, originTip, worktrees | — |
| 6 | record-newer-layout | recordPorts | commonDir | — |
| 6 | record-tick | recordPorts, boardBase | commonDir, defaultBranch, head, ident, push, toplevel, treeWork | — |
| 6 | record-tick-offline | recordPorts, boardBase | check-attr, commonDir, defaultBranch, head, push, toplevel | mirror archive |
| 6 | record-upgrade | recordPorts, boardBase | check-attr, commonDir, defaultBranch, head, ident, toplevel, treeWork | real `gh pr view` |
| 6 | trees-place-joined | recordPorts, boardBase, mainline, remote | commonDir, defaultBranch, ident, toplevel, worktrees | worktree add/remove |
| 6 | workflow-capabilities | recordPorts | commonDir | — |
| 7 | deployed-land | land, boardBase | defaultBranch | — |
| 7 | focus-land | land, boardBase | — | — |
| 7 | join-command | recordPorts, land, boardBase | defaultBranch, head, toplevel, worktrees | real `gh pr view` |
| 7 | join-tidy | recordPorts, land, boardBase | commonDir, defaultBranch, holders, originTip, worktrees | — |
| 7 | land-on-main | land, boardBase | — | — |
| 7 | owner-command | recordPorts, land, boardBase | defaultBranch, ident | — |
| 7 | publish-commands | land, boardBase | defaultBranch, push | publish-docs merge |
| 7 | ship-command | recordPorts, land, boardBase | defaultBranch | — |
| 8 | codex-entry | recordPorts | commonDir, toplevel, worktrees | — |
| 8 | context-stored-runtime | recordPorts | commonDir, worktrees | — |
| 8 | crew-check | — | branch-facts, commonDir, worktrees | — |
| 8 | crew-launch | recordPorts | commonDir | — |
| 8 | crew-overseer-command | — | commonDir, ident | — |
| 8 | crew-tick | — | commonDir | — |
| 8 | pr-log | — | commonDir, head | — |
| 8 | pr-merge | recordPorts, land, boardBase | commonDir, defaultBranch, toplevel | — |
| 8 | pr-open | recordPorts, boardBase | commonDir, defaultBranch, head, push, toplevel | — |
| 8 | pr-wait | — | commonDir, head | — |
| 8 | trees-command | recordPorts, boardBase, mainline | commonDir, defaultBranch, toplevel, treeWork, worktrees | worktree add/remove |
| 8 | trees-place-owner | recordPorts, boardBase, mainline | commonDir, defaultBranch, toplevel, worktrees | worktree add/remove |
| 8 | trees-prune | boardBase | commonDir, defaultBranch, originTip, worktrees | worktree add/remove |

## 5. Test helpers

Use `tests/command-deps.ts` and `fakeCheckout` with the existing phase, join, record and field-write builders. Add only a missing dependency proven necessary in 3a. `tests/stub-runner.ts` provides `notARepoRunner` and strict `gitStub` answers for checkout facts. Keep unrecognized commands loud. Stub external GitHub queries explicitly, particularly join and upgrade.

Use `joinedDocs` for consistent seeds, `joinedFiles` and `withSettings` for real prose in temporary folders, and `seedRecord`, `docOf`, `recordPhaseOf` and `commitLog` for the fake record. Use `fastCrewDeps` for incidental crew setup. `crew-deps.ts` still imports real Git. Provide fresh typed worker states, preserve actual package mutation tests and avoid global mocks.

## 6. Batch checks

1. Name the observable regression and compare existing protection. Choose delete, simplify production, rewrite setup or keep. Supply the live caller and evidence.
2. Preview a structural transformation on a small, uniform set. Exclude real boundaries. For a replacement, introduce an isolated representative defect and show that the relevant protection fails before restoring it. Check refused operations leave protected state unchanged.
3. Run changed cases alone and with related cases. Apply the repository [gates](../_playbook/gates.md) and the [covering Git test principle](ledger/principle-real-git-tests-run-per-commit-while-seams-move.md). Keep the full suite at the end of migration phases. Reuse a qualifying complete run for the same revision. Use `bun check` for types.
4. Record removed test names and surviving coverage or retirement evidence. Refresh timings and checklist decisions, reduce the lock and file inventory where justified, and pick the next batch by measured return. Keep genuine independent setup where shared mutable state would weaken the test.
