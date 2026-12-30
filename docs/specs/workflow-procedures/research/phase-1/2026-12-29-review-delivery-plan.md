# Phase 1: recon and plan

## What the code does today

- A Codex chat types `codex.ts spec "review <spec>"` or `codex.ts spec-review "<spec>"`. `runtime/codex/entry.ts` answers with the opening of `review.md`, the taxonomy and five delegate paths. Claude's skill runs `spec.ts context -` and gets the same opening. Neither holds the council question.
- `review` has no context pack. `contextPack` signals the mode and returns an empty string, so the dispatcher's own warnings are the whole reply.
- `openChat` already assigns the lead, keeps guidance and author context apart and names no menu. It needs no change.
- `session register` moves the default branch forward (`bringMainFolder`) after the delegate paths were checked.

## Measured on Claude Code 2.1.358

- Text a skill interpolates arrives whole up to 30,000 characters. Above that the session gets the first 2 KB and the path of a saved file.
- `${CLAUDE_SKILL_DIR}`, `$ARGUMENTS` and a nested `!` command inside that text stay literal.
- An agent's `skills:` entry `name@spec-driven` loads nothing. `spec-driven:name` loads the skill. `${CLAUDE_PLUGIN_ROOT}` in an agent's body is filled in.
- `review.md` and `specialists.md` together are 27.5 KB.

## Plan

1. `workflowGuide` returns, for `review`, a pointer, a delivery check that fits in the first 2 KB, then `review.md` and `references/specialists.md` byte for byte, each inside a tag that names its packaged path and closes. Other modes keep the opening. A missing or empty file gives a stop that names it, with nothing delivered in part.
2. Codex adds one block for commands and skills of the same package, because it can't fill in `${CLAUDE_SKILL_DIR}`. Delegates stay last.
3. The Codex entry compares the review delegates before and after `session register review`. When they differ it adds the new list, or the refusal, under the registration's own answer.
4. `review.md` names the exact council call and what each seat gets. `persona-council` keeps a caller's question and guidance word for word outside its word cap. `specialists.md` says how each host names a reviewer and that a reviewer only reads.
5. The quality reviewer's skills get names Claude loads, structure first. Its body says where they are when they weren't loaded.
6. `workflow-parity.test.ts` runs on every selection. It checks both entries for the whole procedure, the question, the order of the panel and the total size.

First test: the Codex answer to `review alpha` contains the council question. It fails because only the opening is there.

## After the council on this plan

Three readers looked at the source first and the plan second: whole design and layers (Linus Torvalds), failure modes and proof (flight software), the receiving agent (developer experience). All three keep the plan's shape.

**Adopted**

- Registration always ends with the current reviewers or the refusal, on both hosts. A comparison would hide a list that changed before it, or one that was broken all along.
- Claude's overrides are checked too. `selectedPersona` already knew the host and nobody asked for Claude. The file moves to `runtime/personas.ts`, because both entries use it.
- A missing or empty guide throws, so no delegate list follows it.
- Warnings stand before the guide. Past the limit only the top survives.
- Closing tags prove nothing about the middle. The check at the top names both files and the notice to look for.
- The council's word cap, question count and plain version apply to the lead's own words only. Seats are told that they only read.
- The caller's scope and output contract win over the quality reviewer's own report shape.
- Repeated scheduling lines leave the delegate list, and the mailbox bullets in review §3 shrink to pay for the additions.

**Not adopted**

- Delegates before the taxonomy. Codex cuts the middle of a long answer, so the end is the safer place.
- Shortening the opening of `review.md`. Its order is pinned by a test and it is the sender's stop.
