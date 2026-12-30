# Phase 2: recon and plan

## What the code does today

- Direct request, alias and assigned worker all end in `contextPack` (`commands/context.ts`). `executePack` (`context/packs.ts`) calls `onWorkflow("execute")` only for a ready phase with every required input, no stop, no unanswered park. Both entries then prepend a pointer and the two opening paragraphs of `execute.md`.
- A worker's pack is saved by `retainResult`, which puts `Saved result:` and the byte count in front. The path is known nowhere else.
- A finished phase gives a worker no guide at all, only "Do only what your brief asks for". Merge-back and a review's corrections look the same there. The crew record knows the review (`launch.review`). Only the brief knows about merge-back.
- A phase that still waits for its answer gives a relaunched worker nothing, also when the hub holds the answer it was started for (specs in files; on the board the answer clears the park).
- Work without code gets the opening of the code procedure.

## Sizes

Claude shows up to 30,000 characters of one answer. `execute.md` is 31.5 KB. Packs here are 8 to 10 KB, in the CRM the median was 16.7 KB and the largest 29.2 KB. A worker's pack has no cap.

## Plan

1. **Whole files, no section picking.** `execute.md` becomes the code procedure. Shared steps before the claim move to `references/start-phase.md`, rare answers of `trees place` and `claim take` to `references/tools/worktrees.md`, evidence work to `references/without-code.md`, the two jobs on a finished phase to `references/merge-back.md` and `references/review-correction.md`. Old headings stay as one-line links.
2. **One rule picks the job.** `context/execute-job.ts` is pure: `{ assigned, work: "code" | "evidence" | "merge-back" | "correction" }` or nothing. `onWorkflow(mode, job)` carries it. `Assignment` gains `review` and whether a question has its answer in the hub.
3. **Files by job.** Code: start-phase, execute. Evidence: start-phase, without-code. Merge-back and correction: their own file. A worker gets `references/worker.md` in front.
4. **Order.** Pointer, saved path and byte count, delivery check, host commands, procedure, then the untouched reply.
5. **On Claude, when both don't fit.** A direct caller keeps today's answer: the pack inline and the files to read first. A worker gets the procedure inline and reads its pack at the saved path. Codex has no such limit and always gets both.
6. **A task that reopens before a merge-back worker arrives.** The record can't tell, so the brief itself and `worker.md` say: claim nothing, report it.

First test: the Codex answer to `execute checkout 1` contains the council call. It fails because only the opening is there.
