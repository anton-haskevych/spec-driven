# One Board — Design

## Problem
Work lives in cards, idea files and specs outside the board, and nobody can see all of it in one place. Counts and causes:
`research/`. **For whom:** Anton, Taras, and every agent that asks "what is open?".

## How it fits together

```
"jot this down" ──► card ──► ranked?  no ─► "Not ranked" pile (folded)
                      │        yes ─► the board
                      └──► gets a spec ─► the spec's phases on the board, linked to the card
open spec without an open card ─► one is made for it
```

- **A card is one piece of work.** It says who said it, in their words, and whether a customer was promised it. There is no "idea".
- **Every open spec has at least one open card.** Closing, dropping or unlinking the last one replaces it in the same board change. A card may cover several specs. Keep the original evidence and promises on the original card.
- **A spec still in prep is on the board through its card.** It has no phases yet.

## What people see

List and page:
```
Not ranked (268) ▸        folded; opens on click, or `card list --unranked`
```
In the pile: open cards with no priority, no due date, no promise to a customer, nobody working on them, and no spec
being built. Everything else stays in view, also without a priority.

Folding changes the default display only. Search, duplicate checks and prep can still find work by title,
card number or the old file name, including after a card gains a spec. Until a file has a matching card,
show the work once in the list, even on the first read or offline. Explain any file left behind.

Texts:

| When | Text |
|---|---|
| Capture | `Added c612` (plus priority or due when given) |
| A close is saved locally | `Close saved here. Replacement pending confirmation.` |
| The last card of an open spec is closed on the board | `c97 closed. Work on <spec> continues on c613.` |
| The replacement covers an open spec whose phases all finished | `All phases finished. Is the spec complete?` Show the spec once instead of repeatedly suggesting card closure. |
| A plan that can't be read is about to move | `<spec> stays in files: its plan has <n> boxes but no phases the board can hold. Nothing was changed.` |
| The one-time move is done (once, in the next pack or list) | `Moved to the board: <n> old ideas, <m> specs. <k> stayed: <names and why>` |

## Decisions

| Decision | What we chose | Rejected alternative | Why |
|----------|---------------|----------------------|-----|
| The word "idea" | Gone from everything people see; the stored value stays readable | Removing the value | Older versions still write it, and 253 CRM cards hold it |
| What a jotted-down card is stored as | `asked` | A new value, or none | Older versions drop a card with a value they don't know |
| `/spec idea` | Keeps working, same as `/spec card` | Removing it | People say "idea:"; the word costs nothing |
| Unranked cards | One folded pile | A default priority of p3 | A made-up rank hides that nobody decided |
| A spec that lost its card | Make a new one | Refuse to close the card | The request can be met while the spec goes on; a refusal is one more thing to deal with |
| Moving old ideas and specs | Once, by itself, with the next change in the project | Only when touched (today), or a command | "All the ideas should be moved to cards" · Anton. Overrides "no bulk backfills" for this move |
| Plans the board can't hold | Stay in files, untouched, with a card | Join with an empty plan (today) | It loses the plan |
| Files of moved ideas | Go to `_closed/` with the card's number | Deleted, or left in place | Left files look open; deleted ones break the trail |
| Board default | On for every project with a shared remote; an explicit `off` counts | On only without a settings file (today) | "Enabled for everyone by default" · Anton |

## Edge cases
- **No shared remote:** plans and ideas stay in files, as today.
- **`docs: branch` written on purpose:** the board stays off and the doctor says why. The board needs its documents on main.
- **Offline:** nothing moves; the next change online does it.
- **Two computers at once:** the second finds the first one's cards by their source and adds none. Only a confirmed card number can be used for follow-up work.
- **A file changes during the move:** keep the newer version visible and explain the difference. Never archive it on the strength of its name alone.
- **A spec somebody is working on, here or elsewhere, or whose plan differs on a pushed branch:** left alone, moved by the session that touches it.
- **An idea with a long number in it** (a CI run, an article): moved with the number replaced by `[number]`; the file keeps the original.
