# Phase 4: recon and plan

## What the code does today

- `prep` and `create` have no pack. `contextPack` (`tools/commands/context.ts:94`) signals the mode and returns an empty string, so both hosts deliver a pointer and the opening of the guide. The question to ask, the stops and the send rules are in files the agent has to open.
- `create` on a spec that has `progress.md` delivers the same opening. Only the table in `SKILL.md` refuses. A Codex chat that types `spec-create "alpha"` gets the taxonomy and "Follow create.md" for an existing plan.
- `create.md` writes `$ARGUMENTS` in its commands. Delivered text is not filled in, so a shell would expand it to nothing.
- `prep.md` launches its waves with `subagent_type: "Explore"` only. Codex gets no binding for them.
- The sender path needs no new code. `launchCommand` defers, starts once and looks a lost answer up once.

## Sizes, against the 28,000 characters that arrive whole on Claude

| Part | Characters |
|---|---|
| `prep.md` | 25,686, of which *Spin-off* is 3,455 |
| `create.md` | 13,740 |
| `references/templates.md` | 13,430, of which *With the board on* is 3,622 |
| `references/layout.md`, *Work kinds* to *Phase edges* | 6,054 |
| `references/send.md` | 3,241 |

Everything creation needs is about 36,000, so it can't arrive in one answer.

## Plan

1. `prep` delivers `prep.md` and `send.md` whole. *Spin-off* moves to `references/spin-off.md`: it is for a session that works another spec, and that session stops prep there.
2. `create` delivers `create.md`, the phase rules of `layout.md` and `send.md` whole. The templates come at the write step, after the user agreed on the phases. `create.md` §6 names the one file, says to read it whole then, and lets `settings` choose the board or files.
3. `prep` and `create` for a spec that has `progress.md` answer with the refusal that `SKILL.md` and `prep.md` already state. No mode is signalled, so no guide, taxonomy or delegate list follows. The raw `context` command keeps its empty answer.
4. The delivery check speaks of the mode's own next step instead of "register or delegate" for a review.
5. Codex gets the same command translations for prep and create as for review, with Explore Waves in place of the council.
6. `prep.md` says how each host starts an explorer, and what to check before a finding counts as verified. `create.md` uses `<name>`, and looks for an existing plan again after registration.
7. Tests: both entries for each mode, the alias, the refusal with nothing registered, a seeded folder and a card, the total size, and the author's `launch review` when publication is pending and when delivery is uncertain.

First test: the Codex answer to `create alpha` holds the phase agreement stop and the send steps. It fails because only the opening is there.
