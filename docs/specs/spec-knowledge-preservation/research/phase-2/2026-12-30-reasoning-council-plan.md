# Phase 2: persona council on the plan (2026-12-30)

Scope: instructions that authoring agents follow, their delivery limit, and a fixture with real agent runs. Council: instruction architect (coherence, layers, one source per fact), Linus Torvalds (smells, clean code, maintainability), evaluation scientist (does the text change behavior), incoming worker (interrupted sessions, privacy, small changes).
Inputs: the recon and preflight notes beside this file. Opinions only. All four seats reported.

## Verdicts
| Question | Architect | Torvalds | Evaluation | Worker |
|---|---|---|---|---|
| Stub guide as the home | fits | sound | right | fits |
| Biggest gap | direct create never gets the capture rule | privacy starts too late | answers leak, no control | stage 6 recovery is missed |

## Adopted
| What changes in the plan and where | Why (reviewer and evidence) |
|---|---|
| Cold discovery in `create.md` gets the capture line itself, before *Decide* | Architect. `prep.md` isn't delivered in create (`tools/context/overview.ts:51-59`) |
| `create.md` sub-checkboxes: a task that delivers a declared result carries its label | Architect. `technical.md` asks for it, the plan only declared labels |
| Prep folds the seed into the stub. Create reads the stub, not the seed | Architect. Two live copies of a limit would compete |
| Shareable words only in every card quote, in `card.md` and at prep's card step. A detail left out is named as left out | Torvalds, architect, worker. The quote leaves before the brief stop (`prep.md:105`). The tool refuses contact details only |
| The stub's sections are filled after the brief is written, before the stop, and shown with the brief there | Torvalds, architect, worker. What the brief omits is known then. The user would otherwise never see a misheard limit |
| The comparison stands once, in the cut's step 2. Stage 6 only checks the written files against it | Torvalds, architect. Saves room |
| Stage 6 writes `design.md`, `technical.md` and the phases first, then replaces the stub | Architect, worker. `templates.md` begins with `CLAUDE.md` |
| `phases/` without a plan: read stub, design and technical and compare before asking | Worker. `create.md:15` |
| On a duplicate card say what the new words add, and stop | Torvalds, worker. An offer would be a new step |
| Order test: capture before *Decide*, comparison between the cut and stage 6, stub read in both continuations, move before replace | All |
| The example in `templates.md` comes from another field than the exercise | Evaluation. The phase's own example holds the answers |
| Exercise: isolated project and guide copy, an old-guide control, a prep cut off at the brief and continued without the chat, a seed read, a planted private detail, files scored before readers | Evaluation, architect, worker |

## Not adopted, and why
- **Skip the permanent doctor test** (Torvalds). The phase asks for the check, and phases 3 to 5 build on the fixture. It stays one short test of the fixture and is not called proof of authoring.
- **Every run on both hosts, with a control each** (evaluation). Control on one host. Single runs don't give rates, so a second control adds cost and no certainty.

## Forks for you

None.
