# Phase 6a: persona council on the plan (2026-12-29)

Scope: two new kinds of saved change with delivery while offline, and faster reads of a large board. Council: Pat Helland (uncertain sends, two computers), Robert C. Martin (coherence of the whole path, layers, clean code), Casey Muratori (where the time goes, maintainability), Kent Beck (tests, smells). Helland also owned clean architecture.
Inputs: the recon and preflight notes beside this file, the source, two CPU profiles. Opinions only.

## Verdicts

| Question | Helland | Martin | Muratori | Beck |
|---|---|---|---|---|
| Two kinds, planned purely, sent by the sender that exists | fits | fits | keep | fits |
| Save the card's number | no | no | – | no |
| `taken` for a folder | misses edits | – | – | misses edits |
| `register` brings main first, live | misses the outcome | misses the outcome | – | – |
| Item 8, reads | separate commits | fits, keep unread paths known | too small | no timing test |

## Adopted

| What changes in the plan | Why |
|---|---|
| **Items 1, 2: no card number is saved.** The card is checked at the save and made only on delivery. Until then nobody sees it, so nobody can edit a provisional number | Helland, Martin, Beck. `taken` lives inside one `nextGroup` call, so after a lost answer it would not protect the number |
| **Item 2: a lost plan takes every later change of its spec with it, by the spec's name**, before that change is planned | Helland, Beck. A refused edit touches no path, so a folder never matches it |
| **Items 2, 6: "exists" is a refusal in the new planner.** The marker finds a lost answer. The command alone compares phases, to write a missing `progress.md` | Martin, Beck |
| **`newSpecPlan` loses the wait check and `files`.** `plan apply` wraps the planner with it at the save, and for the first write too | all who read it |
| **Item 3: `namedSpecs` takes the whole change and answers none for a session.** `about: "session"` then holds for starts, closing, publication and claim release. `spec` stays in the arguments, because older versions can't place the row without it | Martin, Beck: `send-first.ts:12`, `publish-live.ts:18` and `next-group.ts` read the arguments directly |
| **Item 3: when the same session wrote something newer, its mode, spec and title still land**, with the newer time | Martin. `card add` writes live and would stamp `execute` before prep's registration arrives |
| **Ending a session takes its waiting registration away**, in the same transaction | Helland. An older sender holds the unknown kind, the closing is forgotten, and the document would come back |
| **`register` brings the main folder to the newest main this computer knows**, without asking. This replaces the first default of the preflight | Helland, Martin: `sync-main.ts:33`, `pinned` exists |
| **Item 8: one spec's display loads the specs around it**, with `specsAround`, instead of a node for each of 551. Crew ticks keep the full read | Muratori. The preflight had put it out of scope. It is the largest part |
| **Item 8: `list` skips `technical.md` and `design.md`.** They stay known to be there, and reading one throws | Muratori, Martin: a missing file and an unread one look the same today |
| `isArchivedPr` is asked once per document, before the PRs | Muratori |
| Git answers are passed on as values. Nothing that a command can move is remembered | Muratori |
| **Tests:** the first one goes through `run()` in `no-waiting.test.ts` for all three commands. `fake-record.ts` sends with the planners of delivery | Beck |

## Not adopted, and why

- **Parse each board document once per view** (preflight, item 8): Muratori shows that all parsing is about 90 ms. Taken out.
- **Hide "no open card" for a waiting plan** (Martin): the plan leaves within seconds, and prep makes the card before that. Left as it is.
- **Load phase prose of finished specs on demand in `list`** (Muratori): only if the measurement after the other steps needs it.

## Forks for you

None. A second author's plan is refused and kept whole, which phase 6 decided for new phases too.
