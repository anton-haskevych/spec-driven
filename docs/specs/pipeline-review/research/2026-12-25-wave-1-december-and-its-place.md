---
date: 2026-12-25
wave: 1
lens: implementation
slug: december-and-its-place
brief: product-brief.md
---

# Recon Wave 1 — how December's review ran, and where it belongs

*Source of record — do not edit. Distilled into the spec by `/spec create`.*
Two explorers, plus the prep session's own reading of the three December conversations. This repo is public: no
customer's words here.

## What was done, in order
1. Map the sources and who is who. 2. Readers list every statement: told as working, promised, asked, complained, loved, admitted. 3. Merge repeats. 4. Checkers give each a verdict against code, production and payments. 5. Second look at the worst. 6. Group unfinished statements into topics, then pieces of work. 7. One agent per piece checks again, trying to prove itself wrong. 8. One writer updates the board, piece by piece. 9. A last attempt to refute "no code" and "live". 10. One page.

Sizes: about 4,270 statements, 4,092 after merging, 1,448 unfinished, 616 topics, 178 pieces, 147 after dropping what wasn't work or wasn't a customer's.

## What worked
- One agent per piece, answer in its own file, a mechanical re-run of its evidence before it finishes: 145 agents, none failed.
- Every item ends in the list or in a dropped file with a reason; a script counts what is missing.
- One writer that looks for the title on the shared board before adding, and holds near matches for a person.

## What didn't
- Big readers and checkers ran out of room (2 of 14 and 9 of 13). One lost all its work, so agents save as they go.
- The first check was wrong in some detail on 88 of 147 pieces. Nothing may reach the board after one check.
- A page built from a selection looked like the whole; Anton caught it.
- Prospects, former customers, messages to send and other people's work were counted until Anton said no.
- Asking for a go he had already given.
- **Never done:** ranking all open work together, settling passed deadlines.

## What a next run needs, none of it recorded today
A cutoff per source, the code version checked, stable ids for statements and pieces, and each decision with its reason. Unfinished and "later" items are checked again even without new messages.

## Reuse from CRM
The two briefs' structure, the verdict scale, the evidence re-run, the coverage count, the writer's rules. The scripts themselves are tied to CRM's folders, database, names and plugin version 2.108.1. Earlier version of the procedure: CRM's `academy-ballroom-board/promise-audit.md`, with two rules worth keeping: "done" needs evidence dated after the report, and only exact dates become deadlines.

## Its place in the plugin
- A new mode touches `tools/context/request.ts:9`, SKILL.md's table, a mode file, an alias folder, the parity table and their tests. `review` is taken: "review the pipeline" parses as review of a spec named "the pipeline".
- A project playbook reaches a session only through a spec's tags. Nothing holds sources, customers or standing rules for a review. A playbook without `match:` is ignored by the loader.
- `card update`, `close`, `drop` and `tag` take one card and one write each. `card load` adds many (2,000 operations) but never edits. A closed card can't be reopened. `card add` doesn't notice duplicates. `card list --json` has priority, due and version, but no "last looked at".
- Agents die with their session, and nothing outside a spec records a long run. Crews run spec phases only.
- State: the board's record is pushed (public in a public repo). The hub is private but on one computer. `docs/journals/` isn't ignored here. The contact filter catches emails and phone numbers, not names or private words.

## Craft
- Mode file and alias shaped like `idea.md` and `skills/spec-idea/`; briefs for agents as reference files beside it, as `crew-brief.md` is.
- Pure rules (ranking, coverage, repeats) in a folder of their own with `rules` in the name; files and Git outside.
- Extend `card-command`, `card-plans` and `workflow-parity` tests.
- Parity row goes in with the last commit before the PR (`gotcha-parity-table-reaches-main-before-its-code`).

## Neighbors
Needs `work-kinds` (the five kinds, live) and `one-board` (only cards, "Not ranked"). `goal-paths` ranks by goal: related.
