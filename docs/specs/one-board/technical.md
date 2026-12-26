# One Board — Technical

Paths under `skills/spec/tools/`. Ground truth: `research/2026-12-25-wave-1-*`; older versions:
`../work-kinds/research/2026-12-25-wave-2-*`.

## The switch
`playbook/settings.ts`:

| Project | `board.record` | `docs` |
|---|---|---|
| Remote, key missing (with or without a settings file, with or without file plans) | on | `main` |
| `record: off` | off | as written, else `branch` |
| `docs: branch` written, `record` missing | off | `branch` |
| No remote | off | as today |

- `loadSettings` and `publishedSettings` use the same function, the second with the remote known to exist.
- Older versions read a missing key as off and keep writing files. A spec they write in files is joined by the next newer session, as today.
- Needs phase 3's refusal first: with the board on, `execute` joins before its first change.

## A plan that can't be held
`plan/join.ts` refuses, before any write, when the files have boxes and the plan has no phases, or when a phase's file doesn't exist on the default branch. `plan/tidy.ts` never cuts a `progress.md` whose boxes aren't all on the record.

## One card per open spec
- `cards/spec-card.ts`: a covering card counts only when it is `open` or `doing`.
- `missingSpecCards(view, specs)`, pure: open specs, prep ones included, without such a card. Title and quote as `specCardSeed` gives them; the asker's words are the brief's first quote when there is one.
- `card close`, `card drop` and `card cover --remove` add the new card in the same batch. The rest is found by the upkeep below. `doctor` warns.
- A spec whose status is `done`, `good-enough` or `abandoned` needs none.

## Upkeep: the moves
`plan/board-upkeep.ts`, a sibling of `plan/upgrade-send.ts`. Started in the background by the first changing command in a project, under a hub lease, then at most once an hour while something is left.

1. Read origin's default branch and the record.
2. **Ideas:** every `_backlog/*.md` on the default branch that isn't a card yet. Same source reference as `card import` (`cards/backlog-card.ts`), so repeats are found at the tip.
3. **Specs:** open specs with a plan in files that `planJoin` accepts, minus those claimed, held by a live session, or changed on a fetched `origin/feat/<spec>*`.
4. **Cards** for open specs without one.
5. One batch per kind through `writeRecord` with `maxOps` 2000. Ids are given in one go from the tip: `nextCardIds(view, n)`.
6. One commit on the default branch: banners for joined specs, idea files moved to `_closed/` with `resolution: card <id>`; `-2` is added to a taken name. `core/land-on-main.ts` learns to remove a path (`publish/commit-onto.ts` shows how).
7. Interrupted anywhere, a rerun finishes: steps 2 to 4 look at what is there, step 6 looks at files whose card exists.

Nothing is stored as "moved": whether something is left is read each time. A protected default branch refuses step 6; the cards stay right, and the line says which files are left.

**Idea files that don't read:** a title with an unquoted colon is taken as written after `title:`. The contact check (`cards/contact.ts`) stays as it is; the move masks a bare run of 10 or more digits.

## Words and lists
- `COMMITMENTS` stays; `idea` is read and shown as nothing. `--commitment idea` is accepted and stored as `asked`.
- `idea.md` becomes `card.md`. `SUB_COMMANDS` gets `card`; `idea` stays and loads the same file.
- `isUnranked(card, covering)` in `cards/`, used by `commands/list.ts`, `cards/list.ts` and `page/plan-rows.ts`. `card list --unranked`.
- The "N backlog ideas" count goes from the board's footer; idea files are read only for projects without a board.
- An overdue card without a priority sorts with p1, not below p3 (`core/schedule.ts`).

## Tests
Extend `settings`, `join`, `spec-card`, `backlog-card`, `card-plans`, `portfolio`, `page-model`, `skill-close-wiring`, `workflow-parity`. New: a pure test of the upkeep's choices, one that an interrupted move finishes without doubles, and one real Git case for removing a path on the default branch.
