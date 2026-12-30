# Phase 5: recon and plan

## What the code does today

- `contextPack` (`tools/commands/context.ts:94`) signals `update`, `handoff`, `card`, `idea` and `list` with an empty pack. `withWorkflow` (`tools/context/overview.ts`) then gives a pointer and the opening of the guide. The agent has to open the file to do the job.
- `resume` is signalled by `resumePack` only when nothing stops the spec. It too gets only the opening.
- `status` never signals. A finished table is unchanged, which is right. But an old layout gives an empty pack, and then nobody says what to do. In Codex the whole answer is empty.
- The same silence follows `resume`, `execute` and `babysit` for a spec that is missing or still in prep. Claude has `SKILL.md` → *Preconditions* in view, Codex doesn't.
- Codex translates the guide's commands only for prep, create, review, babysit, phases and crews (`CALLED_SKILLS` in `tools/runtime/codex/entry.ts`).
- `handoff.md` §1 sends the agent through `update.md` up to and including *Report and nudge*, and `update.md` §9 sends it back to handoff's reflection and commit. That is a second report and a loop.
- A change inside a chat reads "the destination's Overview" (`SKILL.md` → *Changing modes in this chat*). A confirmed resume runs the raw `context execute`, which has the pack and no procedure.
- A missing guide throws away the result that was already read, because `wholeGuide` throws before `said` is used.

## Sizes, against the 28,000 characters that arrive whole on Claude

`resume.md` 13,300, `update.md` 17,600, `handoff.md` 15,600, `card.md` 7,600, `status.md` 8,500, `list.md` 12,100, `references/send.md` 3,200. Handoff and update together don't fit.

## Plan

1. `withWorkflow` delivers the whole guide of every mode: its own file, and beside it `send.md` for prep, create and update, `phases.md` for create, `specialists.md` for review. The opening alone is no longer delivered. `openingOf` stays as the package check.
2. Handoff delivers `handoff.md`. It reads `update.md` whole at its first step, only when there is work to record, and runs §2 to §7. Report and closing belong to a standalone update.
3. When a result and the guide don't fit in Claude's room together, the result stays whole and the guide's files are named. This matters for a long resume pack.
4. When a guide is missing, the answer is the stop line followed by the result that was read.
5. Through a skill's entry (`onWorkflow` present) an empty pack becomes: status → its guide. Resume, execute and babysit → one line that sends to `SKILL.md` → *Preconditions*, without a procedure. The raw `context` command stays empty.
6. A table, a refusal, `Status unavailable`, a stop, an unresolved request and everything with `--local` or `--published` stay byte for byte.
7. *Changing modes in this chat* says: keep what this chat has, read the destination's files whole, and enter once only where the entry gives something no file has: a phase's pack with its procedure, a review's reviewers. A confirmed resume that may work enters `execute <spec> <phase>` once. A context-only one takes the raw pack, and when the user later says to go on, that pack stays and only the files are read.
8. Codex gets the command translation for every mode.
9. A new test `procedure-coverage.test.ts` runs every registered mode and alias through both entries of a copied candidate, plus a missing guide, a long pack and the finished results. A second check holds the list of files in `SKILL.md` to what the code delivers.

First test: `codex.ts spec "handoff alpha"` holds `handoff.md` whole. It fails because only the opening is there.
