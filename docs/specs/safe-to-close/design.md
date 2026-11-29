# Safe to Close — Design

## Problem

`product-brief.md` has the business case. In short: Anton asked "is it on main? can I close?" in 40+ sessions and about
half the time the docs were not there. Three causes, all in the plugin:

1. **A refusal is a dead end.** `diverged on main` (and sync-main's "origin changed the same lines") is printed and left
   "for the next session" (handoff.md:157, review.md:347). ~29 failures to 3 successes in one week.
2. **Some modes never send anything.** Prep's brief and research, create's files and board-off ideas are never committed
   or pushed (research wave 1). A branch pushed with no PR reads as clean everywhere.
3. **Nobody says it.** No report ends with a verdict; the agent writes a good checklist only when asked.

Separately, Anton watches the context counter himself and asks for a handoff at ~400K–700K tokens.

## The close sentence

Every session that wrote something ends with exactly one of these, as its last line. No table, no checklist.

```
Safe:     I wrote everything I learned into the docs, reconciled and pushed them to main; all my work is on the remote. Yes, you can close.
Branch:   I wrote everything I learned into the docs and reconciled them; they and my code are on the remote in PR #1412 (feat/x-pr-a), headed to main. Yes, you can close.
Blocked:  Not yet: <the one thing> — <what I'm doing about it, or what I need from you>.
```

- `Branch:` is the `docs: branch` form, and the form for code on a feature branch: honest about where the work is.
- `Blocked:` names one thing. Examples: "Not yet: phase 3's docs conflict with main in `design.md` — resolving it now."
  "Not yet: `feat/x-pr-b` has 2 commits and no PR — opening it." "Not yet: main has a code commit I won't push — say if
  it should go on a branch."
- The words come from `spec.ts close-check`'s verdict, never from the agent's memory.

## Flows

### End of a mode (handoff, review, prep, create, update's phase close, babysit, idea)

```
reflect + reconcile docs ─▶ commit ─▶ send to origin ─┬─ ok ─────────────────────────▶ close-check ─▶ sentence
                                                      └─ conflict with main ─▶ merge main into this checkout,
                                                                               resolve (spec docs: keep both
                                                                               sides' lines), commit, send again
                                                                               (up to 3 rounds) ─▶ close-check
```

- **Send to origin** is one rule in SKILL.md (*Send to origin*), referenced by name from every mode: `publish-docs` with
  `docs: main`, `push` with `docs: branch`, `merge-back --push` for a lane.
- **Conflict on a branch:** `spec.ts merge-main` merges `origin/<default>` into this checkout and leaves the conflicted
  paths for the session; the session resolves them, commits, sends again.
- **Conflict in the main checkout** (sync-main refused "origin changed the same lines"): `merge-main` resolves in a
  throwaway worktree off origin/main, never in the main checkout, which often holds Anton's edits in progress. When the
  resolved merge is pushed, sync-main fast-forwards the checkout.
- After 3 rounds still conflicting (main keeps moving under parallel sessions) → `Blocked:` sentence naming the files.

### Prep and create

Prep commits and sends its docs at the brief stop and at the lock (brief, stub, every research snapshot). Create commits
and sends the whole spec when it finishes writing. Prep and create run in one session (shipped separately on
`fix/prep-create-one-session`).

### Reconcile (handoff *Reflect*)

Before the commit, the session fixes the facts it changed: a decision that moved goes into `design.md`'s table, a
contract that changed goes into `technical.md`, a phase whose plan no longer matches gets its prose fixed, and a ledger
entry it contradicted gets `superseded-by:`. It doesn't hunt for other drift; review does that.

### Safety net: the Stop hook (every session)

A plugin-wide Stop hook runs after every reply in every repo where the plugin is installed. It is silent unless the
session's tree holds spec docs (`docs/specs/**`) or commits that no remote has, the last change is more than 2 minutes
old, and it hasn't spoken for this state yet. Then it tells the agent: `Unsaved: 3 spec docs and 1 commit aren't on the
remote. Before you stop, run the close step (SKILL.md → *Send to origin*), then end with the close sentence.` Once per
state, so a session mid-work isn't nagged after every reply.

### Context budget (spec sessions)

A hook inside `/spec` reads the session's context size after each tool call.

```
< 500K   silent
≥ 500K   once:   "Context is at 512K tokens. Finish the step you're on, then run /spec handoff."
≥ 700K   every 10 tool calls: "Context is at 704K tokens. Stop at the next clean boundary and run /spec handoff now."
```

execute.md §8's stopping rule gains "context past 500K tokens" as a stop signal; "You cannot measure your own token usage"
goes.

## Decisions

| Decision | What we chose | Rejected alternative | Why |
|---|---|---|---|
| Conflict on publish | Same session merges main, resolves, sends again (≤3 rounds) | Leave it to the next session (today) | Anton: "resolved and retried by the same session"; today's rule failed ~29/32 times in a week |
| Where a main-checkout conflict is resolved | A throwaway worktree off origin/main | A real `git merge` in the main checkout | The main checkout often holds edits in progress; sync-main deliberately never touches it (sync-main.ts:14–18) |
| Merge machinery | Lift merge-back's `mergeIn`/`conflictedPaths`/`notReady` into `publish/merge-in.ts`; share one merge-tree parse | A new merge implementation | Reuse: merge-back already merges and leaves conflicts (research wave 1) |
| Refusal rule | One SKILL.md section *Send to origin*, referenced by name | Edit six copies | Commit a0818ec precedent; every copy changes anyway |
| Verdict | New `spec.ts close-check`, composed from `treeWork`, `mainAhead`, `prView`, `unsavedCodePaths` | Generalise crew close-out | Close-out is crew-shaped; its `isPushed` is wrong after a snapshot merge (craft wave) |
| Close words | One sentence, three forms, from close-check | A checklist (today, when asked) | Anton, 2026-11-28: "I don't really care about the checklist … 'Yes, you can close'" |
| Reconcile | A written step in handoff *Reflect* for facts this session changed | A cross-file content check | No such check exists or is cheap (wave 2); review owns wider drift |
| Safety net | Plugin-wide Stop hook, silent unless unsafe, once per state | Inside `/spec` only; no hook | Anton chose it (2026-11-28): automatic whenever plugin docs are edited, `/spec` or not |
| Context budget home | `/spec` frontmatter PostToolUse hook | Plugin-wide | Only spec sessions have a handoff; frontmatter hooks persist for the session (probed, wave 2) |
| Thresholds | Fixed: warn once at 500K, insist from 700K | A setting (`nudge-at`) | Anton gave the numbers ("500K rather than 400K"); a setting was removed once already |
| The nudge itself | Bring it back | Keep decision-no-context-nudge (2026-09-30) | Anton reversed it: "I ask agent to handoff at about 400K-700K context"; `autoCompactEnabled: false` means compaction never fires as the stop |

## Edge cases

- **No remote / offline:** close-check says `Blocked: Not yet: origin is unreachable — the work is committed here; I'll
  push when it's back.` The Stop hook stays silent offline (it reads local refs only).
- **Deleted spec doc** (`gotcha-publish-docs-skips-deleted-files`): close-check counts it as not on main.
- **Lane in spec-branch mode:** "headed to main" means merged back into `feat/<spec>`; close-check uses the lane facts.
- **Code commits on main:** never pushed by the tools; `Blocked:` names them and asks.
- **Resumed session (`claude --resume`):** frontmatter hooks are gone until `/spec` runs again; the plugin-wide Stop hook
  still runs.
- **Crew worker:** ends with its `Crew:` line as today, plus close-check's verdict in it; the overseer reads it.
- **Babysit while CI runs:** no docs pushes (babysit.md:92); its close step runs after `Merged:`.
