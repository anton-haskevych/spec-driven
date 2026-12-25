---
date: 2026-12-25
wave: 1
lens: implementation
slug: ideas-specs-and-the-switch
brief: product-brief.md
---

# Recon Wave 1 — ideas, specs and the switch

*Source of record — do not edit. Distilled into the spec by `/spec create`.*
Paths under `skills/spec/tools/`. Two explorers; CRM read from its local refs. Older versions: see
`../work-kinds/research/2026-12-25-wave-2-older-versions-and-live.md`.

## The switch
- On without a settings file, with an `origin` and no plans in files (`playbook/settings.ts:98-114`). A settings file without `board.record: on` turns it off (`:200`) and `docs` falls to `branch` (`:130`). So adding any setting to a fresh project turns its board off.
- One hand-made `progress.md` also turns a project without settings off.
- `loadSettings` reads the checkout, `publishedSettings` reads origin's default branch. They can disagree. Writes ask `plan/board-base.ts`.
- `record: on` with `docs: branch` reads as on but every write is refused.
- Needs: a reachable `origin` with a default branch. Offline, `join`, `plan apply` and `card add` refuse and queue nothing.
- Here: crm, anton-platform and spec-driven say `on`. `campaigns` has no settings and 8 file plans, so it is off.
- Tests pin today's default (`tests/settings.test.ts:154-166`). Older versions read a missing key as off.

## Specs
- CRM: 538 specs, 127 on the board, 109 open ones off it: 32 prep (join refuses them), 77 that join accepts. (The brief's 112 was counted by folder name an hour earlier.)
- **Join empties legacy specs.** 7 open ones would join with no phases, though 6 hold 16 to 82 boxes, and one with 5 phases that don't exist. Then the banner says the list is frozen and `join --tidy` cuts it to a stub. Nothing refuses.
- Per spec: a fetch, a scan of every worktree (CRM has 45), `gh pr view` per PR, one record push, one commit on main (`commands/join.ts:153`). No bulk path. All 77 are about 1,250 operations; one batch takes 2,000.
- Several specs in one batch would collide on card numbers: `cards/spec-card.ts:37` gives one id per call. `cards/load.ts` writes many.
- Ticks in another computer's worktrees aren't seen; `join --from-tree` there brings them.
- Way back: `record export <spec> --unjoin`.
- Without a remote, plans in files stay: `plan/phase-writer.ts:58`, `core/spec-state.ts`, `core/progress.ts`.

## A card for every spec
- Made by prep (prose only), and by `plan apply` and `join` when the spec is new on the record. Never repaired later (`commands/join.ts:119`).
- `specCard` counts a done card as covering. Closing, dropping or uncovering the last card of an open spec is allowed. The doctor doesn't check it.
- CRM: 78 of the 109 have no card, 9 only an ended one. On the board, 13 of 56 open specs have only closed cards, `academy-ballroom-migration` among them.

## Ideas
- `idea` is one of three values of a card's `commitment`, a required field that older versions check strictly. A new value or none makes the card vanish for them. `promised` and `asked` are safe to write; `asked` is the default. `idea` has to stay readable: 253 CRM cards hold it and older versions go on writing it.
- Idea files: `backlog/items.ts`, `cards/backlog-card.ts`, `commands/list.ts:57`, `portfolio/*`, `board/render.ts:167`, `doctor/backlog*.ts`, `mainline/load.ts:102`; text in `idea.md`, `SKILL.md`, `prep.md`, `list.md`, `create.md`, `handoff.md`, `README.md`.
- `card import` moves one file per push, finds repeats by its source at the tip (safe across computers), reads the checkout. `card load` moves many at once but doesn't find repeats.
- Files can't be moved on main without a checkout: `core/land-on-main.ts` only writes. `publish/commit-onto.ts` can express removals.
- CRM's 237 files: 223 import as they are. 7 have a broken title line (unquoted colon) and are invisible today. 3 are refused because an id of 10 or more digits reads as a phone number (`cards/contact.ts`). 4 already are cards. One would overwrite a file in `_closed/`. 137 documents link to idea files.

## Cards nobody ranked
- They sort after p3 even when overdue (`core/schedule.ts:65`). No view folds them; the page groups by the tag's priority, not the card's (`page/plan-rows.ts:48`).
- CRM: 125 of 321 open cards, plus about 145 of the files. A folding pattern exists (`page/render-plan.ts:18`).

## Reuse
`specCard` and `coveringCards`; `card import`'s repeat check; `card load`'s one batch; `plan/upgrade-send.ts` (upgrade with the next write, retry later); `old-files/` (keep the originals).

## Neighbors
`work-kinds` changes the same lists, page and card commands: this spec comes after it. `pipeline-review` sorts what this brings together.

## Craft
- Default detection stays in `playbook/settings.ts`. The one-time move is a sibling of `plan/upgrade-send.ts`. Tests: `settings.test.ts`, `backlog-card.test.ts`, `spec-card.test.ts`, `join.test.ts`, `portfolio.test.ts`, `page-model.test.ts`, fakes as in work-kinds' craft recon.
- Don't fold file plans and board plans into one reader; projects without a remote keep files.
