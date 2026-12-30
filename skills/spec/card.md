# Card Mode

## Overview

Answer a question without saving anything. For a clear request to capture work, check that it qualifies as a card and look for duplicates. Preserve the user's words and omit contact details. Save one card on the shared board or in a file when the board is off. Report the result and stop. A refusal leaves the request unsaved. Editing, closing or promoting a card needs its own request.

## Where cards live

Check `board.record` in `spec.ts settings` or the pack’s Settings line.

- **Board on.** Capture on the shared record. Use `asked` by default. Use `promised` only for an actual promise to a customer. Files in `docs/specs/_backlog/` stay accessible during migration.
- **Board off.** Keep one file per card in `docs/specs/_backlog/`.

## What is a card

A card is work the team in `board.people` will build, fix or run: a feature, a bug fix, a data correction we make, a spec. Its done evidence is a commit, a data check or a teammate's word that they did it.

Never a card, even when someone promised it or asked for it:

- **Talking:** a call, meeting, demo, check-in or Q&A to hold; a message, email, text or list to send; "follow up with", "ask", "remind", "confirm with", "review X with the customer".
- **Someone else's work:** what a customer, their owner or their staff does: pay an invoice, collect a student's card, approve a list, resume an autopay, cancel their old software.
- **Checking:** a one-off check you can run now ("make sure the Dec 1 autopays charged", "verify X"). Run it and report.
- **Waiting:** a row that only waits on the customer while our side is done. That never keeps a card open either: close it.

Instead, offer once, in the reply, to do it now or draft it ("I can draft the text to Chasity"), and track nothing. The test: if closing it would mean "we talked" or "they did it", it is not a card.

## A question about cards

Answer from `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts list <key words>` or `spec.ts card list --json`, save nothing and stop.

## Capture

For board entries, follow the [card commands and privacy rules](references/tools/board.md#cards).

Triggered by `/spec card <text>`, `/spec idea <text>`, or by the user saying "idea: …", "add to the backlog", "jot this down for later" in any session.

A clear request authorizes one capture in the configured store. Preserve the exact words, with technical limits and later corrections in order. Quote only what everyone who can read the board or the repository may see. Leave private details out of the quote and say so in your reply. Ask which text or target the user meant if either is unclear, or if the request could mean an edit, close, drop, archive or promotion. Never use a capture to make one of those choices. Check existing work before saving and stop after reporting the result.

0. **Check it is a card** (*What is a card*). If it isn't, say so in one line and offer to do or draft it; write nothing.
1. **Look for an existing card.** Run `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts list <key words>`. Search by title, card number or original file slug, including folded cards and cards linked to a spec. For a board card use `spec.ts card list --json` to check the origin quote and links. Check unmatched files too. Without Bun, skim the titles in `docs/specs/_backlog/`. If the same work already exists, identify it, say what the new words add or correct, and stop. Preserve its wording and any promise.
2. **Write it down.**

   **Board on:** Infer the kind from the requested result when it is clear. Use `design` for a draft or mockup to agree on, `code` for a change to the repository, and `setup` for configuration, data or account work without code. If unclear, ask “Does this need a design, a code change or just setup?” before saving.

   Run `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts card add "<title>" --quote "<the user's words, verbatim>" --app <host> --commitment asked --work <kind> [--priority p0-p3] [--due YYYY-MM-DD] [--tag <word>]…`. Use `codex` in Codex and `claude-code` in Claude Code. For a customer promise substitute `--commitment promised`. Use the confirmed number from `card: c<n> added …`. If publication is uncertain, check the board before retrying. It refuses offline (a new card is never queued): say so and write nothing; never fall back to a file. Never put contact details in the title or quote.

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

   Aim for under 120 words. Preserve a longer quote intact. Leave out `priority` and `due` unless the user gave them; never invent urgency (the same goes for the card's flags). Cards carry no `owner:`: owners are set on specs, on someone's word, with `spec.ts owner`.
3. **Confirm in one line.** Say `Added c612` with the actual number, or `Added <slug>` for a file. Include priority and due when given. If the new board card has no priority, due date or promise, add `· Not ranked`.
4. **Board off, send the file** like any spec doc: `git add <file>` and `git commit -m "[card] <slug>" -- <file>`, never a bare `git commit` (the checkout may hold other work), then send it as [*Send to origin*](references/send.md) step 2 says (on the default branch, `spec.ts push`). In a session working a spec, end with `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts close-check <spec-name> --also <file>`'s sentence; a session on no spec ends with the send's `Remote:` line, since close-check judges one spec. Board on, the card is already on the record: nothing to send.

## Close or drop a card

With the board on, use `spec.ts card close <id> "<evidence: a merged commit, a data check, the assignee's word>"` when it was done without a spec, `spec.ts card drop <id> "<why>"` when it was dropped, `spec.ts card update <id> --priority … --due …` to re-prioritise. A card is never deleted.

## Using a card file on the board

When the board is on and the requested card still lives in a file, import it before changing it.

1. Run `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts card import <slug>` (prep adds `--cover <spec>`). The body becomes the origin quote. Tags, priority and due date carry over.
2. If already imported, check the named card and its source. Preserve a changed file and report the difference. If the import is unconfirmed, stop before any follow-up.
3. Apply the requested change to the confirmed card. Leave the original file in place for automatic archival. The list omits a matching file once the card is confirmed. Keep a different or newer file accessible and report the discrepancy.

## Close or drop a file

Board off. When a card is done without a spec, or the user drops it:

1. Add a `resolution:` line to its frontmatter: what fixed it plus the commit or link (`resolution: fixed in a3f9c21`), or `resolution: dropped — <why>`.
2. Move it with `git mv docs/specs/_backlog/<slug>.md docs/specs/_backlog/_closed/<slug>.md`, creating `_closed/` if needed.

Closed items stay for the record; the list view ignores them.

## Promote

`/spec prep <slug>` or `/spec prep <card-id>` starts a spec from the original request. Go there as [Changing modes](SKILL.md#changing-modes-in-this-chat) says. Board off, it closes the file with `resolution: promoted → docs/specs/<name>/` when the spec folder is created; board on, link the existing card to the new spec (prep.md → Stage 2).

Keep the original words in the archive and the brief. Continue in the same author session and stop for separate approval of the brief before research.

## What this mode does not do

- No spec folder, no research, no phases. That is `prep`.
- No bulk imports from other trackers. Cards arrive one at a time, as people have them.
