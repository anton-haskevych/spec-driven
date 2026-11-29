# Safe to Close — Design

## Problem

`product-brief.md` has the business case. In short: Anton asked "is it on main? can I close?" in 40+ sessions, and
about half the time the docs were not there. There are three causes, all in the plugin:

1. **A refusal is a dead end.** `diverged on main` (and sync-main's "origin changed the same lines") is printed and left
   "for the next session" (handoff.md:157, review.md:347). In one week that rule failed ~29 times and worked 3 times.
2. **Some modes never send anything.** Prep's brief and research, create's files and board-off ideas are never
   committed or pushed (research wave 1). A branch pushed with no PR reads as clean everywhere.
3. **Nobody says it.** No report ends with a verdict; the agent writes a good checklist only when asked.

Separately, Anton watches the context counter himself and asks for a handoff at ~400K–700K tokens.

**Scope rule (review 2026-11-28):** every check here is about *this session's spec and this session's writes*, never
the whole tree. The main checkout is shared: prep, review, create and the overseer run there, Anton edits there, and
another spec's half-written docs are often in it.

## The close sentence

Every session that wrote something ends with exactly one of these. No table, no checklist.

```
Safe:     I wrote everything I learned into the docs, reconciled and pushed them to main; all my work is on the remote. Yes, you can close.
Branch:   I wrote everything I learned into the docs and reconciled them; they and my code are on the remote in PR #1412 (feat/x-pr-a), headed to main. Yes, you can close.
Unopened: I wrote everything I learned into the docs and reconciled them; they and my code are on the remote on feat/x-pr-a, whose PR opens when phase 5 is done. Yes, you can close.
Blocked:  Not yet: <the one thing> — <what I'm doing about it, or what I need from you>.
```

- `Branch:` is the form for `docs: branch` and for code on a feature branch with a PR. It is honest about where the
  work is.
- `Unopened:` covers the normal state in the middle of a PR group: the branch is pushed and its PR opens only once the
  whole group is ready (execute §10). It is safe. It becomes `Blocked:` only when every code phase of the group is
  ticked and still no PR exists. close-check never opens a PR itself; that stays with execute §10 and `ship:`.
- `Blocked:` names one thing. Examples:
  - "Not yet: this spec's `design.md` conflicts with main — resolving it now."
  - "Not yet: main has a code commit I won't push — say if it should go on a branch."
  - "Not yet: I can't ask GitHub about the PR (gh: not logged in)."
- **The words come from `spec.ts close-check <spec>`**, which prints the sentence itself as its last line. Modes print
  it as is; the wording lives in one file.
- **Placement:** directly after the mode's report block, before *Next sessions* or execute §10's question. The rows
  and the question stay the thing Anton answers.
- **Crew workers** print no sentence; their `Crew:` line is unchanged. The overseer's `close-out-run` already checks
  the worker's tree.
- **Information, not blockers:** another spec's dirty docs, and Anton's uncommitted code in the main checkout. They are
  listed above the sentence as one `Also here:` line.

## Flows

### End of a mode (handoff, review, prep, create, update's phase close, babysit, idea)

```
reflect + reconcile docs ─▶ commit this spec's folder ─▶ send to origin ─┬─ ok ──────────────────────▶ close-check ─▶ sentence
                                                                         └─ refusal names resolve-docs ─▶ resolve-docs: throwaway
                                                                            tree at origin/main, docs side merged in; resolve
                                                                            (keep both sides' lines); resolve-docs --push
                                                                            (up to 3 rounds) ─▶ close-check
```

- **Send to origin** is one rule in SKILL.md (*Send to origin*), referenced by name from every mode:
  - `publish-docs` with `docs: main`;
  - `push` with `docs: branch`;
  - `merge-back --push` for a lane.

  A refusal that names a command is followed by running that command.
- **Commit only this spec's folder:** `git commit -- docs/specs/<name>/` (plus a backlog file this session wrote),
  never a bare `git commit` that sweeps in what Anton staged.
- **A conflict is always docs-only.** publish-docs merges a snapshot holding only spec docs, and sync-main refuses code
  on main. So the fix never merges main's code anywhere. `spec.ts resolve-docs` cuts a throwaway worktree at the
  fetched `origin/<default>` and merges the docs side into it:
  - on a feature branch, the publish snapshot;
  - in the main checkout, local main's spec-doc commits.

  The session resolves the docs there, commits, and runs `resolve-docs --push`, which lease-pushes to main. The branch
  then catches up as it does today: snapshot merged back, or sync-main fast-forward. The main checkout is never merged
  in place.
- After 3 rounds still conflicting (main keeps moving under parallel sessions) → `Blocked:` sentence naming the files.
- A branch's own copy of a resolved file can still conflict when its PR merges. Babysit's *Conflict* already handles
  that, with gates.

### Prep and create

- **Prep:** commits and sends its docs at the brief stop (brief, stub, research so far), so a session closed while Anton
  reads the brief loses nothing. At Stage 6 (lock) it sends again, and prints the sentence only when the session stops
  there.
- **Create:** when it runs in the same session (`fix/prep-create-one-session`), the sentence comes at the end of
  create, which commits and sends the whole spec when it finishes writing.
- **Idea (board off):** the file is committed alone (`git commit -- <file>`) and sent. A session working a spec ends
  with `close-check <spec> --also <file>`; a session on no spec ends with the send's `Remote:` line, since close-check
  judges one spec (phase 3, 2026-11-28).

### Reconcile (handoff *Reflect*)

Before the commit, the session fixes the facts it changed:
- a decision that moved goes into `design.md`'s table;
- a contract that changed goes into `technical.md`;
- a phase whose plan no longer matches gets its prose fixed (deliverables and edges through `spec.ts phase …`);
- a ledger entry it contradicted gets `superseded-by:`, and its INDEX row is marked `[superseded → <new>]`.

It doesn't hunt for other drift; review does that.

### Safety net: the Stop hook (every session)

Two plugin-wide hooks run in every repo where the plugin is installed:

- **The recorder (PostToolUse on `Write|Edit|MultiEdit|NotebookEdit`)** appends the written path to a per-session temp
  file when the path is under a spec root. That costs nothing visible.
- **The Stop hook** reads that file. When it is missing or empty, the hook exits before any git call; a plain session
  pays one file check per reply. Otherwise the hook asks git whether those paths are uncommitted, or committed but on no
  remote.
  - When some are, it blocks once for that set of paths: `Unsaved: you wrote 3 spec docs that aren't on the remote
    (docs/specs/x/design.md, …). Commit them (git commit -- <paths>) and send them (bun <plugin>/…/spec.ts push |
    publish-docs), then end with spec.ts close-check's sentence. If you're waiting on the user's answer, say so in one
    line and stop.`
  - There is no age gate: the last reply of a session is exactly when it must speak.
  - `stop_hook_active` keeps the one-line "waiting on you" reply from looping.

Code commits and other sessions' docs are not the hook's business. Anton chose the trigger: "whenever some of the
documents owned by the spec plugin are edited". Files written through Bash (spec.ts phase writers) aren't recorded;
`/spec` modes run close-check anyway.

### Context budget (spec sessions)

A hook inside `/spec` reads the session's context size after each tool call.

```
< 500K   silent
≥ 500K   once:   "Context is at 512K tokens. Finish the step you're on, then run /spec handoff."
≥ 700K   every 10 tool calls: "Context is at 704K tokens. Stop at the next clean boundary and run /spec handoff now."
```

execute.md §8's stopping rule gains "context past 500K tokens" as a stop signal, and the line "You cannot measure your
own token usage" goes.

## Decisions

| Decision | What we chose | Rejected alternative | Why |
|---|---|---|---|
| Conflict on publish | Same session resolves and sends again (≤3 rounds) | Leave it to the next session (today) | Anton: "resolved and retried by the same session"; today's rule failed ~29/32 times in a week |
| How a conflict is resolved | `resolve-docs`: docs side merged into a throwaway tree at origin/main, lease-pushed; one path for branch and main checkout | `git merge origin/main` into the branch (first draft) | The conflict is always spec docs only; merging main brings code in, skips `gates.after-merge-main`, can conflict in code, and goes against "main reaches the spec branch through lanes" (review 2026-11-28, ledger `decision-docs-conflict-resolved-on-main`) |
| Throwaway tree placement | Per session under `<git-common-dir>/spec-board/resolve-docs/<session>`, removed on every exit | One fixed path | Parallel sessions collided; nothing reaped a stray tree |
| Guard before pushing to main | `git diff --name-only <tip> HEAD` only spec docs, no markers, no MERGE_HEAD | `codeOnDefaultBranch` | `git log --name-only` lists no files for a merge commit |
| Merge machinery | Real `git merge` in the throwaway tree; `conflictedPaths` shared | Lift `mergeIn`/`notReady` and a shared merge-tree parse (first draft) | Not needed by the feature once the branch is never merged into (value first) |
| Refusal rule | One SKILL.md section *Send to origin*; refusal lines name `resolve-docs` | Edit six copies; prose matches wording | Commit a0818ec precedent; a named command can't silently stop matching |
| Verdict | New `spec.ts close-check <spec>`, scoped to the spec, rendering the sentence | Generalise crew close-out; whole-tree facts | Close-out is crew-shaped; the main checkout is shared (review 2026-11-28, ledger `decision-close-scoped-to-session`) |
| Facts reuse | `pendingSpecDocs` (snapshot base), `laneTreeFacts`, `prView` with a lookup state | A two-dot docs diff, crew `laneFacts`, `mainAhead` | The fact must agree with the tool that clears it |
| A fact close-check can't read | Blocks (`Not yet: I can't read …`); a fault-injection test fails each read in turn | Read as "nothing there", as `commitsOnNoRemote` did | A tool whose job is "Yes, you can close" must never say it because a read failed (council 2026-11-28) |
| No PR mid-group | Safe (`Unopened:`) | Blocker "opening it" (first draft) | PRs open when the group is ready; blocking would open them early or teach Anton to ignore the sentence |
| Close words | One sentence, four forms, printed by close-check | A checklist (today, when asked); each mode phrasing it | Anton, 2026-11-28: "I don't really care about the checklist … 'Yes, you can close'" |
| Reconcile | A written step in handoff *Reflect* for facts this session changed | A cross-file content check | No such check exists or is cheap (wave 2); review owns wider drift |
| Superseded entries | INDEX row marked `[superseded → x]`; the doctor warns when row and `superseded-by:` disagree | Packs read every entry's frontmatter | Keeps the pack filter pure; respects `superseded-by: none` |
| Safety net | Plugin-wide recorder + Stop hook on this session's spec-doc writes, once per path set | Inside `/spec` only; whole-tree status; a 2-minute quiet gate | Anton chose every session (2026-11-28); whole-tree pushed other sessions' work; the gate silenced the last reply |
| Context budget home | `/spec` frontmatter PostToolUse hook | Plugin-wide | Only spec sessions have a handoff; frontmatter hooks persist for the session (probed, wave 2) |
| Thresholds | Fixed: warn once at 500K, insist from 700K | A setting (`nudge-at`) | Anton gave the numbers ("500K rather than 400K"); a setting was removed once already |
| The nudge itself | Bring it back | Keep decision-no-context-nudge (2026-09-30) | Anton reversed it: "I ask agent to handoff at about 400K-700K context"; `autoCompactEnabled: false` means compaction never fires as the stop |
| Codex | Not supported: no pilot wiring | Add close-check to `LOCAL_REPORTS` | Anton, 2026-11-28: "fuck codex, we ain't doing it" |

## Edge cases

- **No remote / offline:** close-check says `Not yet: origin is unreachable — the work is committed here; I'll push when
  it's back.` It fetches only the default branch and this branch, and tells a slow origin apart from an unreachable
  one. The Stop hook reads local refs only; a repo with no remote at all counts nothing as unpushed
  (`commitsOnNoRemote`).
- **Deleted spec doc** (`gotcha-publish-docs-skips-deleted-files`): on a pushed feature branch the PR carries the
  deletion to main, so it is not a blocker. In the main checkout, `push` sends the commit.
- **Lane in spec-branch mode:** "headed to main" means merged back into `feat/<spec>`. close-check uses
  `laneTreeFacts` (`trees/lane-facts.ts`): merged into the spec branch, and only spec docs beyond it. `merge-back --push`
  saves the lane again after publishing, so its snapshot merge isn't left local.
- **A squash-merged branch** whose remote branch was deleted: the merged PR's head counts as on the remote, so its
  commits are pushed and its docs (same content as main) aren't pending; it is safe with no special rule (ledger
  `decision-merged-pr-head-counts-as-on-remote`). Code commits after the merge block; so does a closed PR, and a PR
  whose base isn't the default branch.
- **`gh` fails** (not logged in, network): its own blocker, never read as "no PR".
- **Code commits on main:** never pushed by the tools; `Blocked:` names them and asks.
- **Detached HEAD:** close-check and resolve-docs refuse up front.
- **Resumed session (`claude --resume`):** frontmatter hooks are gone until `/spec` runs again; the plugin-wide hooks
  still run.
- **Crew worker:** `Crew:` line as today, no sentence.
- **Babysit while CI runs:** no docs pushes (babysit.md:92); its close step runs after `Merged:`.
