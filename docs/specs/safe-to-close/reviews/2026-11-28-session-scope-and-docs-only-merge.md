---
date: 2026-11-28
spec-phase-at-review: Phase 1 — Send to origin, and retry on a conflict (nothing started)
agents: [principal-engineer, integration-architect, adversarial-tester, code-quality-reviewer, prior-art-reviewer]
slug: session-scope-and-docs-only-merge
---

# Review — session-scope-and-docs-only-merge

*Source of record — do not edit. Actionable findings are applied to the spec and ledger by the review run itself.*

## Summary

The spine is right: one *Send to origin* rule, a read-only verdict assembled from existing pieces, and two small hooks with
a pure core and a thin main. All five reviewers said fix-then-proceed; nobody said the approach is wrong.

Two design errors run through phases 1, 2 and 5, and each would make the close sentence lie:

1. **Everything reads the whole tree, but the main checkout is shared.** Prep, review, create and the overseer all run
   "here", and Anton's own edits sit there too. This checkout right now holds another spec's uncommitted docs
   (`docs/specs/goal-paths/`). As written, close-check and the Stop hook would either push another session's
   half-written brief or end every session `Not yet`. Raised by four of the five reviewers.
2. **The conflict fix merges all of main's code to resolve a conflict that only ever involves spec docs.** publish-docs
   merges a docs-only snapshot into main (`snapshot.ts:45-55`, `publish.ts:44-46`), so `diverged on main` is always a
   spec-doc conflict. `git merge origin/<default>` into a feature branch brings in code, skips `gates.after-merge-main`,
   can conflict in code files, and goes against the recorded "main reaches the spec branch through lanes" decision. The
   main-checkout variant also had the parents in the wrong order, used one fixed shared worktree path, and pushed through
   a guard (`codeOnDefaultBranch`) that can't see what a merge commit changed.

The remaining findings correct close-check's facts so that it agrees with the tools that clear its blockers:
- docs-not-on-main comes from the snapshot's own base;
- no PR in the middle of a group is normal;
- a lane uses `trees/lane-facts.ts`;
- a merged PR wins over an ahead count;
- a failed `gh` lookup is its own state;
- the Stop hook's 2-minute gate made it silent on exactly the reply it exists for.

## Forks put to the user

None. No two reviewers contradicted each other on a design decision, no finding moves scope between specs, and no
reviewer called the approach wrong. Graduation candidates: none.

During the review Anton ruled out Codex: "fuck codex, we ain't doing it. Codex sucks". The two Codex-pilot findings are
rejected, and the spec drops its `LOCAL_REPORTS` line.

## Resolved by the synthesizer

- **One docs-only resolver for both cases (`spec.ts resolve-docs [--push]`), replacing `merge-main`.** A throwaway
  worktree is cut at the fetched `origin/<default>`. Into it goes the docs side: the publish snapshot on a feature
  branch, or local main's spec-doc commits in the main checkout. That puts origin first-parent, as in sync-main and
  publish. The session resolves the docs, then `--push` lease-pushes against the pinned tip. Before pushing it refuses
  anything outside spec docs (`git diff --name-only <tip> HEAD`), leftover conflict markers and a merge still in
  progress. It removes the tree on every exit, and the branch catches up the way it does today (`mergeSnapshotBack`;
  sync-main fast-forward).
  - **Why this over merging main into the branch:** no code enters a branch at handoff, no gate run at 600K tokens, and
    no special case for `feat/<spec>` or lanes.
  - **Accepted cost:** the branch's own copy of a resolved file still differs from main, so the PR can conflict later.
    Babysit's *Conflict* already handles that, with gates (babysit.md:81-84).
- **The worktree path is per session** (`<git-common-dir>/spec-board/resolve-docs/<session>`, under `stateDirIn`).
  On entry, an existing one is removed. The board's workspace scan skips that folder.
- **The refusal lines name the command.** `diverged on main …` and sync-main's `origin changed the same lines …` end
  with `— run spec.ts resolve-docs`. *Send to origin* then says "follow the command a refusal names", instead of
  matching wording.
- **Dropped from phase 1:** the shared merge-tree parse and the `merge-in.ts` lift. resolve-docs uses a real `git merge`
  in its own tree and needs only `conflictedPaths`, which moves to a shared place. Value first: neither extraction was
  needed by the feature (code-quality F9).
- **close-check takes the spec: `close-check <spec>`.** It counts as blockers:
  - this spec's uncommitted docs, plus any backlog file the session wrote;
  - on a feature branch, all uncommitted code and all unpushed commits;
  - in the main checkout, local-main commits that touch this spec (code there is `codeOnDefaultBranch`'s refusal).

  Other specs' dirty docs and Anton's uncommitted code in the main checkout are printed as information, never as
  blockers.
- **close-check facts reuse what clears them:**
  - docs not on main → a new `pendingSpecDocs(git, main)` exported from `snapshot.ts` (`snapshotBase` +
    `specDocChanges`);
  - lanes → `laneTreeFacts` from `trees/lane-facts.ts`;
  - `mainAhead` is dropped (in a feature tree it would blame another session);
  - every fact is computed first, then the blockers are ranked;
  - a merged PR whose `headRefOid == HEAD` is safe, a closed PR blocks, commits after a merge block;
  - `prLookup: failed` is its own blocker ("can't ask GitHub").
- **No PR mid-group is safe.** New form `safe · branch, PR opens when the group is done`. It blocks only when every code
  phase of the group is ticked and no PR exists. close-check never triggers `pr open`; that stays with execute §10.
- **Deleted spec docs:** on a pushed feature branch, the PR carries them to main, so no blocker. In the main checkout,
  `push` sends the commit. A deletion never blocks with no remedy.
- **close-check renders the sentence itself** (last line, Safe / Branch / Blocked). Modes print it as is, so the words
  live in one file.
- **The sentence goes right after the mode's report block, before *Next sessions*** or execute §10's question, so the
  rows remain the thing Anton answers.
- **Crew workers keep their `Crew:` line unchanged and print no sentence.** `close-out-run` already checks the tree for
  the overseer. Two channels would disagree, and `findCrewLine`'s `next` regex would read the verdict.
- **`pushLane` saves the lane again after `publish()`**, so the local snapshot merge isn't a lasting "commit no remote
  has".
- **The Stop hook judges only spec docs this session wrote.** A tiny plugin-wide PostToolUse recorder (matcher
  `Write|Edit|MultiEdit|NotebookEdit`) appends a written path to `tmpdir()/spec-driven-written-<session>` when it falls
  under a spec root. The Stop hook reads that file and exits before any git call when it is missing or empty.
  - In a plain session, that is one file-exists check per reply.
  - Code commits are close-check's business, not the hook's: Anton's trigger was "documents owned by the spec plugin".
  - Known gap, accepted: files written via Bash (spec.ts phase writers) aren't recorded. `/spec` modes run close-check
    anyway.
- **The 2-minute quiet gate is dropped.** The state key is the sorted set of this session's unsaved paths; ahead counts
  are no longer part of it. The message lets a session that is waiting on the user say so in one line and stop.
  `stop_hook_active` keeps that from looping.
- **Spec roots come from `specRoots(projectDir)`**, not a hard-coded `docs/specs`, and `findProjectDir`'s fallback is
  tested explicitly. The no-remote guard is `commitsOnNoRemote` (exported).
- **The message is self-contained:** absolute `$CLAUDE_PLUGIN_ROOT/…/spec.ts` commands, because a plain session never
  loaded SKILL.md.
- **The ledger filter stays pure.** The reconcile step marks the INDEX row in the existing `[superseded → x]` form. The
  doctor's `checkLedgerIndex` warns when an entry's `superseded-by:` (other than `none` / `null` / `-`) and its row
  disagree. `ledger-scope.ts` doesn't change.
- **Reconcile edits prose directly.** Deliverables and edges go through `spec.ts phase …`.
- **Context budget hook:**
  - reads the tail in growing chunks (256 KB → 1 MB → 4 MB) until a usage line appears;
  - skips zero-usage synthetic lines;
  - memory is `{ warned, calls, insistedAt }`, written atomically through one shared `sessionStateFile` helper extracted
    from `plan-version.ts`;
  - `budgetResponse(tokens, memory)` is pure.
- **Phase 6 marks spec-loop-automation's `decision-no-context-nudge` superseded** and fixes its two prose lines.
- **The board's `main-ahead` row** points at the command that works (`resolve-docs` when sync-main refuses a conflict),
  not at `push`, which refuses.
- **Phase 3 sends at prep's brief stop.** At Stage 6 it sends only when the session stops there. When create follows
  in the same session (`fix/prep-create-one-session`, not yet on main), the sentence goes at the end of create.
- **Real-git cases** go to files fast-tests isn't moving to fakes, or onto the fake seams where it already has. Adds
  `related: fast-tests`.
- **Phase 6 stays independent (PR B, no edge).** Its SKILL.md frontmatter and wiring-pin edits are small. Whichever PR
  lands second merges main. A `same-files-as` edge would make PR B wait for phase 2.

## Findings

Severity is the synthesizer's. "v" = verified against code, "u" = unverified.

| # | Finding | Signal | Sev | V | Raised by | Applied as |
|---|---|---|---|---|---|---|
| 1 | close-check and the Stop hook read the whole shared tree: they push other sessions' docs, or block forever | consensus | critical | v (git status shows goal-paths docs; technical.md:17,111) | AT F1, IA F1, PE F2, PA F7 | Scope to the spec / session-written paths |
| 2 | merge-main merges main's code to fix a docs-only conflict; no gate; code conflicts | consensus | high | v (snapshot.ts:45-55, publish.ts:44-46) | PE F1, AT F5, IA F5 | resolve-docs, docs-only, off the checkout |
| 3 | A code edit made while resolving slips past the code-on-main guard (`log --name-only` lists no files for a merge) | consensus | high | v (push.ts:91) | AT F3, IA F4 | Diff guard + marker check before `--push` |
| 4 | Main-checkout merge has the wrong parent order | consensus | high | v (sync-main.ts:61, publish.ts:48) | AT F11, CQ F2, IA F4 | Cut at origin tip, merge the local side in |
| 5 | One fixed worktree path collides and leaks; push mechanism unnamed | consensus | high | v (prune only reaps under the tree root) | AT F4, CQ F3, PA F5, PE F1 | Per-session path under `stateDirIn`, leasePush, cleanup on every exit |
| 6 | Pushed branch with no PR blocks every mid-group handoff and invites an early `pr open` | consensus | high | v (execute.md:66, handoff.md:194) | AT F2, IA F2 | New safe form; block only when the group is ready |
| 7 | "Docs not on main" is a two-dot diff, unlike publish-docs' base; flags other sessions' docs | consensus | high | v (snapshot.ts:57-64) | PA F1, CQ F1, AT F8 | `pendingSpecDocs` from snapshot.ts |
| 8 | Deleted docs block forever, nothing clears them | consensus | medium | v (snapshot.ts:39-40) | AT F7, CQ F1 | Not a blocker on a pushed branch; main checkout pushes them |
| 9 | Lane fact cites crew-shaped `laneFacts`; `trees/lane-facts.ts` already exists | consensus | high | v | PE F7, CQ F5, IA F3, PA F2 | `laneTreeFacts` |
| 10 | After `merge-back --push` a lane holds a local snapshot merge, so it reads Blocked | unique-insight | high | v (publish.ts:60, commands/merge-back.ts:23-24) | IA F3 | `pushLane` saves again after publish |
| 11 | Blocker order and gh failure: a squash-merged deleted branch reads "commits no remote has"; `prView` failure = no PR | unique-insight | high | v (gh.ts:36-37) | AT F6 | All facts first; merged headRefOid wins; `prLookup: failed` |
| 12 | 2-minute gate silences the hook on the last reply | unique-insight | high | inferred (Stop fires as the reply ends) | PE F3 | Gate dropped |
| 13 | Stop hook re-does treeWork's queries without the no-remote guard or nested roots; ahead count in the state key nags per commit | consensus | medium | v (changes.ts:74-79, spec-folders.ts:36-52) | PE F5, CQ F7, PA F3, IA F11, AT F9 | specRoots, commitsOnNoRemote, paths-only state |
| 14 | Sentence wording defined in eight mode files | unique-insight | medium | v | PE F4 | close-check renders it |
| 15 | Close sentence after *Next sessions* contradicts the reply line | unique-insight | low | v (handoff.md:192-196) | IA F10 | Placed before *Next sessions* |
| 16 | No tool reads a verdict in `Crew:`; the `next` regex would misread it | consensus | medium | v (crew-line.ts:21) | IA F7, PA F8 | Crew line unchanged |
| 17 | Superseded filter puts I/O into a pure filter and would drop `superseded-by: none` entries | consensus | medium | v (ledger-scope.ts:31, doctor/ledger.ts:7) | PE F6, CQ F8, IA F8, PA F6 | INDEX convention + doctor agreement check |
| 18 | Undeclared overlap with fast-tests (real-git files) and prep-create-one-session (Stage 6 isn't a close) | unique-insight | medium | v (fast-tests draft; branch unmerged) | IA F9 | related: fast-tests; phase 3 prose |
| 19 | Transcript tail of 256 KB can hold no assistant line (big screenshots); memory races | unique-insight | medium | inferred | AT F10, CQ F12 | Growing chunks; atomic memory with counter |
| 20 | `mainAhead` in close-check blames other sessions from a feature tree | unique-insight | medium | v (board/main-ahead.ts:18-24) | PA F7 | Dropped |
| 21 | close-check placed in publish/ would import board/pr/crew | unique-insight | medium | v | CQ F4 | Pure verdict + renderer in publish/, gathering in commands/ |
| 22 | Refusal lines name no command; prose matches wording | unique-insight | low | v (publish.ts:24) | CQ F11 | Lines name `spec.ts resolve-docs` |
| 23 | Third and fourth hand-rolled tmpdir memory files | unique-insight | low | v (lesson-recall.ts:38-53, plan-version.ts:34-80) | PA F9 | Shared `sessionStateFile` |
| 24 | Reconcile edits deliverables by hand on joined specs | unique-insight | low | v (frozen-plan-edits.ts) | PA F10 | Deliverables through `spec.ts phase` |
| 25 | Board main-ahead row and spec-loop-automation prose left stale | unique-insight | low | v (render.ts:120) | IA F12 | Phase 1 row; phase 6 supersede |
| 26 | Babysit's prose merge of main would sit beside a new command | unique-insight | low | v | PA F4 | Superseded by #2: resolve-docs is docs-only onto main; babysit's PR-conflict merge stays as is |
| 27 | 5 s fetch of everything times out in CRM | unique-insight | medium | inferred | AT F12 | Fetch only default + this branch (pinDefault-style) |
| 28 | Detached HEAD, retry counter in prose only | unique-insight | low | v (push.ts:53-54) | AT F13 | Refuse detached HEAD; resolve-docs prints `round n/3` from session state |
| 29 | Shared merge-tree parse is optional cleanup, untagged shape | unique-insight | low | v | CQ F9 | Dropped from phase 1 |
| 30 | `count` helper copied a third time | unique-insight | low | v | CQ F10 | Superseded: no merge-in lift |
| 31 | Phase 6 shares SKILL.md / skill-wiring with PR A | unique-insight | low | v | IA F9 | No edge; noted in phase 6 |

## Rejected or unverified

- **Codex local-pilot findings** (CQ F6, IA F6): rejected on Anton's word, "fuck codex, we ain't doing it". The spec
  drops `LOCAL_REPORTS` instead.
- **PE F2, "intersect with paths from the transcript tail"**: replaced by the PostToolUse recorder, which is cheaper and
  doesn't depend on the tail size.
- **IA F9, "give phase 6 `same-files-as: [1, 2]`"**: rejected (see *Resolved*). PR B stays independent.
- **AT F4, "Edit/Write may be refused inside `.git/`" (unprobed)**: the worktree moves under `spec-board/` in the git
  common dir, which is still inside `.git`. Phase 1's first deliverable probes one Edit there. If it is refused, the
  tree goes under the trees root with a reserved name.
