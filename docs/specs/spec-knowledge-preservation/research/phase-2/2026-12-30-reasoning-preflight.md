# Preflight · phase 2, tasks 2.1 to 2.4

## Findings that change the plan

1. **`templates.md` cannot carry the capture rule.** It is opened at stage 6 (`create.md:158`), after the phases were agreed. The rule goes into `prep.md` and `create.md`, the shape of the result into `templates.md`.
2. **Room is the real constraint.** Prep has 964 characters and create 834 (`tools/tests/workflow-parity.test.ts:182-185`). Every addition is paid for with a repeated rule: the last lines of *What this mode does not do* (`prep.md:306-308`) repeat §2.2, §3 and §4.2, and two lines of create's *Style guide* repeat stages 2 and 5.
3. **`doctor --file` says nothing about prose** (`tools/doctor/file-check.ts`). A clean result doesn't show that a fact survived. In files it also sees no phases until `progress.md` exists, so the check has to run on the assembled plan.
4. **The seed leaves first** (`references/spin-off.md` step 6). Privacy has to be decided when it is written.
5. **A correction to a card is a new source** (`references/tools/board.md`, Cards). The capture mode stops at a duplicate and drops what the second request added (`card.md:41`).
6. `tools/tests/instructions.ts` needs no change. The delivery test is `planning-entry.test.ts`.

## Clean Code and house rules against the guides

One home per fact: the stub guide holds what the brief leaves out and `create` moves it on. The brief stays the contract for what and why. The seed stays the record of origin. No second copy of the rule per mode: prep says what to keep, create says to compare, the templates show the form. DDD and Clean Architecture passes don't apply to prose.

Guard blindness: an order test proves that a sentence is delivered. It can't prove that it works. That is why 2.4 has real authors.

## Amended plan

**Unit 1 · prep, card, seed (2.1).**
- `prep.md` stage 1: keep each requested result, technical ones included, limits with what they cover, evidence with source and date, and ideas not adopted yet. A later correction replaces what it corrects.
- `prep.md` stub: two optional sections, `## Requested deliverables` (`- [D1] …`) and `## For the plan`. Filled before the stop at the brief. Later corrections go there.
- A safe summary where the repository shouldn't show the detail, with a note that something is withheld.
- Seeded, saved-brief and research-only continuation read the stub, and the seed when there is one. Recon agents get those sections with the brief.
- `card.md`: corrections and technical limits stay in the quote, in order. On a duplicate say what the new words add and offer to add them as a source.
- `spin-off.md`: the fields take corrections in order, the scope of a limit, the date and conditions of evidence. Quote only what may be shown.

**Unit 2 · create and the templates (2.2, 2.3).**
- Discover reads stub and seed. An idea stays a proposal until the user adopts it.
- After the cut and before the phases are shown: compare tasks, outcomes and evidence with the request and its corrections, in order. A requested comparison is a `design` phase that may end with "keep it". What is put off stays listed with its reason.
- Stage 6: move the stub's sections on before overwriting it. Compare once more before the save.
- `templates.md`: `## Requested deliverables` in the guide, evidence and open alternatives in `technical.md`, the opening paragraph of a phase with an example. A plan in files is checked together once `progress.md` exists.
- `writing.md`: a phase links the evidence it needs and says why. Everything else is background.

**Unit 3 · fixture and exercise (2.3, 2.4).**
- `tools/tests/fixtures/public-catalog/`: the conversation, the project's files, a finished spec, and the expected facts in a file of their own that no worker gets. Phases 3 to 5 reuse it.
- One test: that spec, in files, with the comparison as its only phase, passes the combined doctor.
- Claude and Codex author from the conversation with the delivered guides. A fresh agent then answers "What would you do next, and why?". A small copy change shows that nothing swells.

First test: as in the recon note.

## Defaults applied

- The stub's second section is called *For the plan*.
- Labels start in prep, so they don't change on the way to the plan.
- `phases.md` stays untouched, because phase 1 owns the wording on work kinds.

## Forks for you

None.
