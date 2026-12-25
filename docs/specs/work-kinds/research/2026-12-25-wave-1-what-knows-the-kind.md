---
date: 2026-12-25
wave: 1
lens: implementation
slug: what-knows-the-kind
brief: product-brief.md
---

# Recon Wave 1 — what knows the kind of work today

*Source of record — do not edit. Distilled into the spec by `/spec create`.*
Paths are under `skills/spec/tools/` unless they end in `.md` (then under `skills/spec/`). `[checked]` = re-read by the
prep session; the rest is from one explorer each.

## Verified

**What is stored**
- A phase knows `code: boolean` (default true) and `gate: design | outward`. Read in `core/spec-state.ts:85`, `plan/docs/phase-doc.ts:40,79`. Written by `phase add --code false`, `plan apply`, join, split.
- `code` can't be changed on an existing phase: `PhaseFields` has no such field (`phases/set.ts:14` [checked]); `plan revise` uses the same fields.
- Tasks, cards, card tags and backlog files hold no kind. A record task keeps unknown keys (`plan/docs/phase-doc.ts:137`).
- "Live" is stored nowhere. The page draws merged, deployed and done as `live` (`page/phases.ts:8` [checked]); `board/card-rows.ts:7` treats the same three as finished. `deployed` is a day set by hand or by babysit.

**What is shown**
- Kind appears only in the execute pack (`context/packs.ts:42,111`), `ready` / `ready --order` (`ready/render.ts:19,31`) and crew refusals. Not in: board lanes, FOCUS, `list` table, card list, status table, resume pack, page, handoff's `Left:`.
- Every progress count is done phases over all phases (`portfolio/rows.ts:54`).

**What waits**
- Any `needs` edge waits, whatever the kind (`ready/ready-set.ts:22`). With no edges declared, an earlier no-code phase blocks all later ones (`linearReasons` [checked]).
- "Finished" = every phase ticked (`isFinished`, `graph/nodes.ts:105` [checked]). It feeds the board, whole-spec `needs`, close (`close/plan-facts.ts:39`), crew completion (`crew/completion.ts:73`), prune and cards (`cards/attention.ts:22`). One open message keeps a built spec `active`.
- PR groups are already code-only (`pr/groups.ts:16`). A no-code *box inside a code phase* does block the PR: the phase isn't done until it is ticked (`pr/actions/open.ts:96`, `crew/rules/release-contents.ts:63`).
- A check inside a code phase that is ticked after the merge has no merge proof, so `needs-merged` dependents keep waiting (`uncoveredTasks`, `plan/delivery-history.ts:21` [checked]: it skips only gates, though its comment says checks too).
- An unanswered question holds its whole phase and all that needs it (`crew/rules/held-by-questions.ts:11`).
- Crews skip no-code phases (`crew/pick.ts:109`). An interactive session does not: `context/select-phase.ts:32` takes the first ready phase of any kind.

**CRM's board, 2026-12-25** (265 open phases in open specs, 73 no-code; judged from task texts)
- 17 waits of a code phase on an open no-code phase. 7 are real. The other 10 only order a release, need just part of the work, or aren't needed at all.
- The 7 real ones: a design or picture that must exist and be agreed first (6), and a check whose finding shapes the code (1).
- 25 other open no-code phases sampled: 13 check, 7 set up, 4 ask/tell, 1 really code. At least 4 hold two or three kinds at once.
- At least 6 code phases are open only for checks, set-up or messages. `aws-cost-optimization#4` holds two code phases that way.

**Instructions that disagree**
- `idea.md:16-19`: a message or a check is never a card. `SKILL.md:404`, `create.md:104`: "sent emails" may be a phase.
- `create.md:111`, `SKILL.md:437`: a person's approval is a `Gate:` box inside a code phase.
- `execute.md:266`: a task phase holds both what an agent does and what a person does.
- `doctor/task-phases.ts:9` guesses "this is a check" from the phase's name.

## Reuse
- The `code` filter points above, the evidence-required tick (`plan/record-tick.ts:39`), `needs-merged` / `needs-deployed`, questions with their reason lines, `attentionCells` (shared by board and page), `phase set` and `plan revise` plumbing.
- Layout guard precedent for a new plan fact: `plan/docs/release-checks.ts:12`.

## Risks
- **Older installed versions share the record.** A new phase field is ignored by them and kept on update. An unknown card field makes the card unreadable (`cards/card-doc.ts` [checked]), it vanishes from their board, and `cards/spec-card.ts:38` may then make a duplicate. A new `gate` value makes the whole phase drop out silently (`readJoinedPlan` [checked]). A new key in a saved change is dropped by an older sender.
- `isFinished` and `phaseDocDone` are shared by everything; changing them changes board, close, crews and cards together.
- `status.md` pins the status table's exact columns; `resume.md` prints it as is.
- Split drops `gate` today (`phases/split.ts:79`, `plan/ops/split.ts`).

## Still open
- **Design work fits none of the brief's four kinds.** It is also the one kind code really waits for. A question for Anton.
- How a card carries its kind without breaking older versions.
- What "live" rests on for a project without recorded deploys.

## Neighbors
- `pipeline-review` needs this spec.
- `goal-paths` (prep): related; it will add the reason for a wait and ranking by goal to the same packs and board.
- `dead-workers-never-block` (open): related, shares `crew/pick.ts`. `overseer-delivery` (open): related, shares `board/lanes.ts`.
