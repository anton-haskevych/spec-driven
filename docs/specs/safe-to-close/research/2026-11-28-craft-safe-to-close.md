---
date: 2026-11-28
wave: 3
lens: craft
slug: safe-to-close
brief: product-brief.md
---

# Craft Wave — safe-to-close

*Source of record — do not edit. Distilled into the spec by `/spec create`.*

Three read-only agents: naming & placement, tests & fixtures, extraction. `T/` = `skills/spec/tools/`.

## Naming & placement (each new piece against an exemplar)

| Likely new piece | Lives in | Mirror |
|---|---|---|
| Command: what this tree holds that is not on its way to main, one verdict line | `T/publish/` beside `push`/`sync-main`/`publish-docs` (alt: `T/workspaces/` beside `changes.ts`); shell `T/commands/<name>.ts` | verdict shape `T/crew/close-out.ts:3–41` (facts → `missing[]` → one line); shell `T/commands/sync-main.ts:7–11`; line `Label: a · b · c` like `remoteLine` (`T/publish/render.ts:6–13`) |
| Merge a ref into this checkout, leave conflicts for the session | new file in `T/publish/` named for what it does (principle 9: extract on the second use) | lift `mergeIn`/`notReady`/`conflictedPaths` from `T/publish/merge-back.ts:63–84`; conflict line `T/publish/merge-back-render.ts:13` |
| Context-budget hook | `T/hooks/<kebab-noun>.ts` | `T/hooks/lesson-recall.ts` (memory interface :9–12, pure `recallResponse` :18–36, tmpdir session memory :38–45, fail-open main :55–66); rate limit `T/hooks/plan-changed.ts:18–25` |
| Plugin-level hook (main checkout without `/spec`) | plugin root `hooks/hooks.json`, scripts stay in `T/hooks/`, called as `$CLAUDE_PLUGIN_ROOT/skills/spec/tools/hooks/<x>.ts` | `~/.claude/plugins/marketplaces/claude-plugins-official/plugins/ralph-loop/hooks/hooks.json:1–15`, `hookify/hooks/hooks.json:1–30` (`timeout: 10`); `plugin.json` needs no `hooks` field |

- Commands: table `T/spec.ts:49–82` (`name: { usage: X_USAGE, run }`), kebab-case noun or verb-noun, `node:util` `parseArgs` strict (`T/commands/merge-back.ts:38–46`). Pinned by `T/tests/commands-table.test.ts` (usage starts with the name; every `tools/spec.ts <x>` named in a mode file must exist).
- Local-pilot allowlist `T/runtime/workflow-capabilities.ts:10,35` refuses new commands by default; a read-only report goes in `LOCAL_REPORTS`.
- Results are tagged unions (`MainSync` `T/publish/sync-main.ts:8–12`, `LaneMerge` `T/publish/merge-back.ts:14–22`); refusals `` `${command}: ${reason}` `` with the next step in the tail.
- README.md:107 ("registers only once `/spec` is invoked, so other sessions get no hooks") must change if a `hooks.json` lands.

## Fixtures: reuse vs create

- **Gates:** per-commit = `bun run test:fast` (~5 s, git tripwire, ignores `*.git.test.ts`) + the covering `bun test <name>.git` when `publish/`/`trees/` change; pre-PR = full `bun test` + typecheck (~340–440 s).
- **Real-git budget is full:** `REAL_GIT_FILES` 75/75 (`T/tests/real-git/allowlist.ts:81`). Add cases to existing listed files — `publish-merge-back.git.test.ts` (merge-in, conflicts: `laneFor` :20, `landOn` :28–34, conflict case :50–58), `tree-work.git.test.ts` (new git argv for the verdict, `repoWithOrigin` + `isolatedRunner` :14) — or raise the cap with a reason in the same diff. New `.git` files build repos in `beforeAll` (`real-git/repo-builds.ts:9`).
- **Reuse as-is:** `T/tests/git-repo.ts` (`repoWithOrigin` :83, `.clone` :89, `isolatedRunner` :17); `T/tests/stub-runner.ts` (`stubRunner` :8, `strictRunner` :74, `sequencedRunner` :44, `routeGh` :58, `notARepoRunner` :65, `gitStub` :104 — already answers `status --porcelain -z`, `remote`, `rev-list --count HEAD --not --remotes`); `T/tests/command-deps.ts` (`fakeCheckout` :18); `T/tests/pr-factories.ts` (`prView` :3, `ghPrViewJson` :19); `T/tests/fake-clock.ts`; the hand-built `GhClient` literal in `pr-main-compare.test.ts:11–29`; `gitAnswering` in `board-main-ahead.test.ts:14–28`.
- **Verdict tests:** pure facts → verdict like `crew-close-out.test.ts:23–25`; runner test like `crew-close-out-run.test.ts:35–40`; command report like `publish-commands.git.test.ts:24–28`.
- **Hook tests (plain `*.test.ts`):** transcript line builders `sessions-transcript.test.ts:7–11` (`prompt`, `said`, `toolUse`, `toolResult`) — **create** assistant lines carrying `message.id` + `message.usage`; memory dir injected like `sessionPlanMemory(sessionId, dir = tmpdir())` (`T/plan/plan-version.ts:34`) with `mkdtempSync` in `beforeEach`; assert `hookSpecificOutput.additionalContext` (`plan-changed-hook.git.test.ts:32–33`); clock `T0` + `at(seconds)` (:13–14). A Stop hook's unsafe check uses `gitStub`/`strictRunner`, never `systemRunner` (tripwire).
- **Wiring:** frontmatter hook list pinned exactly at `skill-wiring.test.ts:37–43` (`collectCommands` :29–34 walks any event, incl. Stop); `:45–51` requires `$CLAUDE_PLUGIN_ROOT` and an existing script. **Create** a wiring test for `hooks/hooks.json`. Prose pins use `section()` (:124–127) and `test.each` (:223–225). Not pinned today: handoff.md:157 / review.md:347 refusal text, "Handoff complete", execute.md:149.
- **Pack budget:** execute pack `< 30_000` chars (`context-command.test.ts:161`).
- **Settings:** `tests/settings.test.ts:46,55` expects `nudge-at` unknown; a threshold setting changes it.

## Extraction

- **Extract now:**
  1. merge-tree parse → a structured result (tree | conflict with paths | failure) shared by `publish.ts:20–27` (`mergeTreeOutcome`) and `sync-main.ts:56–62` (`mergeCommit`); callers keep their own wording. Retry needs the paths as data. Pins: `publish.git.test.ts:9–20`, `push.git.test.ts:235`, `publish-merge-back.test.ts:44–46`, `publish-commands.git.test.ts:51`.
  2. `mergeIn` / `conflictedPaths` / `notReady` out of `merge-back.ts:63–84` behind a neutral result type; callers `mergeLane` (:27, :33), `pushLane` (:43) + the new ones.
  3. A tail reader + pure "last usage" parser beside `T/sessions/transcript.ts` (skip a cut first line; dedupe by `message.id`); leave `lastTurnText`/`parseLastTurn` (crew needs the whole last turn).
  4. The send-to-origin / refusal rule as one SKILL.md section referenced by name, replacing `handoff.md:157`, `review.md:347` (keep `⚠ Not on origin` at :351), `prep.md:308`, `execute.md:69`, and the identical "Sync first" paragraph in `prep.md:35`, `review.md:15`, `create.md:7`. Precedent commit a0818ec; name refs pinned like `skill-wiring.test.ts:185,223–224,232`.
- **Compose, don't extract:** `treeWork` (keep its "any remote ref" meaning; board and session stamps depend on it) + `mainAhead` (needs a fetched base sha) + `prView` (as is) → a new per-tree verdict next to them.
- **Don't extract:** `closeOutVerdict` / `closeOutLine` / `babysitterVerdict`; `isPushed` (HEAD == origin/branch is wrong after the snapshot merge, `lane-close-out.ts:37–38`) and `hasHandoffSince` (crew launch time); `laneFacts`; `mergedHeads` / `pruneCandidates`; the two `count` helpers (different failure modes); `inTheWay`; the `SKILL.md:108` tool description; `capabilities.md:19` (Codex pilot's own no-retry boundary — needs an explicit decision).

## Near the caps (principles.md:25 — function < 50, file < 250; no test enforces it)
- `T/tests/skill-wiring.test.ts` 278 lines — already over; split by topic before adding pins.
- `T/board/render.ts` `attentionCells` 42 lines — rewording the main-ahead row (:120 dead-end "push them") or a new row kind goes over 50.
- Others fine: `publish/push.ts` 104, `merge-back.ts` 89, `sync-main.ts` 77, `publish.ts` 62, `crew/close-out-run.ts` 88.

## Decisions for create's Decide stage (surfaced, not resolved)
1. **Main-checkout merge.** `sync-main` deliberately never touches the checkout (`sync-main.ts:14–18`); a real `git merge` there can leave conflict markers in Anton's main checkout. Allow it (session resolves, then pushes) or keep main read-only and resolve elsewhere.
2. **Hook homes.** Context budget in `/spec` frontmatter (spec sessions only, lost on `--resume`) or plugin `hooks.json`; the main-checkout unsafe check needs `hooks.json` (every session, every repo) and must stay silent unless unsafe.
3. **"Reconciled"** as a prompted review-§5-style step (edit `design.md`/`technical.md`/phase prose, retire superseded ledger rows) — no content check exists; also fix the ledger filter that ignores `superseded-by:` (`context/ledger-scope.ts:18,32`)?
4. **Thresholds** fixed in code (400K / 700K) or a setting (reverses `nudge-at`'s removal, `tests/settings.test.ts:46,55`).
5. **Command name** for the verdict (e.g. `close-check`, `unsaved`, `safe`), and the close sentence for `docs: branch` projects ("on the remote, in PR #n").
6. **Codex pilot** (`capabilities.md:19` "do not retry"): leave as is or align.
