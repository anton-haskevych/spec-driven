# Idea Mode

## Overview

Answer a question without saving anything. For a clear request to capture work, check that it belongs in the backlog and look for duplicates. Preserve the user's words and omit contact details. Use an idea card when the board is on and a backlog file otherwise. Report the result and stop. A refusal leaves the idea unsaved. Editing, closing or promoting it needs its own request.

## Where ideas live

Where it lives depends on the board (`spec.ts settings` prints `board.record`; a pack's `Settings:` line says `board record on`):

- **Board on:** an idea is a card with `commitment: idea` on the shared record (*Capture* step 2). Files already in `docs/specs/_backlog/` stay and are still listed; each becomes a card the next time it is touched (*Touching an idea file*).
- **Board off:** one small file per idea in `docs/specs/_backlog/` (*Capture* step 2), exactly as before.

## What is a card

A card (or a backlog file) is work the team in `board.people` will build, fix or run: a feature, a bug fix, a data correction we make, a spec. Its done evidence is a commit, a data check or a teammate's word that they did it.

Never a card, even when someone promised it or asked for it:

- **Talking:** a call, meeting, demo, check-in or Q&A to hold; a message, email, text or list to send; "follow up with", "ask", "remind", "confirm with", "review X with the customer".
- **Someone else's work:** what a customer, their owner or their staff does: pay an invoice, collect a student's card, approve a list, resume an autopay, cancel their old software.
- **Checking:** a one-off check you can run now ("make sure the Dec 1 autopays charged", "verify X"). Run it and report.
- **Waiting:** a row that only waits on the customer while our side is done. That never keeps a card open either: close it.

Instead, offer once, in the reply, to do it now or draft it ("I can draft the text to Chasity"), and track nothing. The test: if closing it would mean "we talked" or "they did it", it is not a card.

## Capture

For board entries, follow the [card commands and privacy rules](references/tools/board.md#cards).

Triggered by `/spec idea <text>`, or by the user saying "idea: …", "add to the backlog", "jot this down for later" in any session.

A clear request authorizes one capture in the configured store. Preserve the exact words. Ask which text or target the user meant if either is unclear, or if the request could mean an edit, close, drop, archive or promotion. Never use a capture to make one of those choices. Check existing work before saving and stop after reporting the result.

0. **Check it is a card** (*What is a card*). If it isn't, say so in one line and offer to do or draft it; write nothing.
1. **Check it isn't already there.** Run `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts list <two or three key words>`. If an open spec or idea already covers it, say which and add to that one instead (a line in the idea's body, or a note for the spec's next session). Without Bun, list `docs/specs/_backlog/` and skim the titles.
2. **Write it down.**

   **Board on:** Infer the kind from the requested result when it is clear. Use `design` for a draft or mockup to agree on, `code` for a change to the repository, and `setup` for configuration, data or account work without code. If unclear, ask “Does this need a design, a code change or just setup?” before saving.

   Run `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts card add "<title>" --quote "<the user's words, verbatim>" --app <host> --commitment idea --work <kind> [--priority p0-p3] [--due YYYY-MM-DD] [--tag <word>]…`. Use `codex` in Codex and `claude-code` in Claude Code. Print its `card: c<n> added …` line; that number is the idea's name from now on. It refuses offline (a new card is never queued): say so and write nothing; never fall back to a file. Never put contact details in the title or quote.

   **Board off:** write the file `docs/specs/_backlog/<kebab-slug>.md`:

   ```markdown
   ---
   title: <one line, the thing itself, not the problem statement>
   tags: [<taxonomy values or plain words: area, domain, team>]
   priority: p0 | p1 | p2 | p3   # only if the user said how urgent it is
   due: YYYY-MM-DD            # only if the user gave a date
   created: <spec-bump.sh --now>
   ---
   <the user's original wording, including spacing and line breaks>
   ```

   Aim for under 120 words. Preserve a longer quote intact. Leave out `priority` and `due` unless the user gave them; never invent urgency (the same goes for the card's flags). Ideas carry no `owner:`: owners are set on specs, on someone's word, with `spec.ts owner`.
3. **Confirm in one line**: `Added idea <slug>` (or `<c-number>`) plus its priority or due if set.
4. **Board off, send the file** like any spec doc: `git add <file>` and `git commit -m "[idea] <slug>" -- <file>`, never a bare `git commit` (the checkout may hold other work), then send it as [*Send to origin*](references/send.md) step 2 says (on the default branch, `spec.ts push`). In a session working a spec, end with `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts close-check <spec-name> --also <file>`'s sentence; a session on no spec ends with the send's `Remote:` line, since close-check judges one spec. Board on, the card is already on the record: nothing to send.

## Close or drop a card

Board on, for an idea that is a card: `spec.ts card close <id> "<evidence: a merged commit, a data check, the assignee's word>"` when it was done without a spec, `spec.ts card drop <id> "<why>"` when it was dropped, `spec.ts card update <id> --priority … --due …` to re-prioritise. A card is never deleted.

## Touching an idea file

Board on, and the idea is still a file in `docs/specs/_backlog/`: the touch makes it a card first.

1. `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts card import <slug>` (prep adds `--cover <spec>`). Its body becomes the card's quote, and its tags, priority and due date carry over. A file another session already imported is refused with that card's id: use that card.
2. Do the touch on the card: close, drop or update as above (prep: nothing more).
3. Move the file out of the list: add `resolution: card <id>` and `git mv` it into `_backlog/_closed/`. The list already hides a file a card came from, so a session that skips this shows nothing twice.

## Close or drop a file

Board off. When an idea is done without a spec ("the directory typo idea is fixed"), or the user drops it:

1. Add a `resolution:` line to its frontmatter: what fixed it plus the commit or link (`resolution: fixed in a3f9c21`), or `resolution: dropped — <why>`.
2. Move it with `git mv docs/specs/_backlog/<slug>.md docs/specs/_backlog/_closed/<slug>.md`, creating `_closed/` if needed.

Closed items stay for the record; the list view ignores them.

## Promote

`/spec prep <slug>` grows an idea into a spec. Prep reads the idea as its starting ask. Board off, it closes the file with `resolution: promoted → docs/specs/<name>/` when the spec folder is created; board on, the idea's card covers the new spec instead (prep.md → Stage 2).

Keep the original words in the archive and the brief. Continue in the same author session and stop for separate approval of the brief before research.

## What this mode does not do

- No spec folder, no research, no phases. That is `prep`.
- No bulk imports from other trackers. Ideas arrive one at a time, as people have them.
