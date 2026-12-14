import { join } from "node:path";
import { markdownFilesIn } from "../../core/files";
import { isRecord } from "../../core/frontmatter";
import { parseJson } from "../../core/json";
import type { Result } from "../../core/result";
import { allowedStatuses } from "../../core/taxonomy";
import { createOffer } from "../../plan/planning-intent";
import { prepLenses } from "../planning";
import { runAuthorReviewCycle, type PlanningStep } from "./author-review-cycle";
import { planningStatus, type Draft } from "./planning-entry-local";
import { withPlanningHost, type PlanningLocation } from "./planning-host";
import { requestReviewPublication } from "./review-publication-request";
import { requestPublication } from "./publication-request";
import { authorInvitation, receivePlanningReview } from "./planning-review";

function draft(file: unknown): file is Draft {
  return isRecord(file) && Object.keys(file).length === 2 && typeof file.path === "string" && typeof file.text === "string";
}

export function planningStep(scope: PlanningLocation, input: unknown): PlanningStep | undefined {
  if (!isRecord(input)) return;
  const { action, title, brief, files } = input;
  const size = Object.keys(input).length;
  if (action === "idea" || action === "resume-idea") {
    const { request, keywords, paths } = input;
    if (typeof keywords !== "string"
      || !Array.isArray(paths) || !paths.every(path => typeof path === "string")) return;
    if (action === "resume-idea" && size === 3) return { ...scope, action, keywords, paths };
    if (action === "idea" && size === 5 && typeof title === "string" && typeof request === "string")
      return { ...scope, action, request, title, keywords, paths };
  }
  if (action === "prep" && size === 2 && typeof brief === "string") return { ...scope, action, brief };
  if ((action === "prep" || action === "research") && size === 1) return { ...scope, action };
  if ((action === "propose" || action === "create") && size === 2 && Array.isArray(files) && files.every(draft))
    return { ...scope, action, files };
}

const usage = `Private local planning from the isolated author checkout
bun <root>/skills/spec/tools/runtime/codex/planning-request.ts <installer-home> <catalog-socket> <revision> <original> <spec>
Use the installed canonical skill in the same native session. Leave CODEX_HOME unset.
Use the pinned revision of this isolated installation. Never pass a thread ID or approval.
Send one JSON object on stdin. For each question return stdout verbatim as the final answer.
Use the actual native answer. Never turn corrections, pause or silence into assent. Stop on any refusal.

1. On "idea <quote>" send {"action":"idea","request":"idea <quote>","title":"...","keywords":"...","paths":["..."]}.
   Preserve the exact text. Report the saved file and stop. On a lost acknowledgement repeat that same request.
2. On explicit "prep <spec>" for an open idea send {"action":"resume-idea","keywords":"...","paths":["..."]}.
   Read the saved words and continue at 3 in this turn. Never infer prep from a capture.
3. On "prep <spec>" send {"action":"prep","brief":"..."} for a new brief.
   For an existing prep-only checkout, start here with {"action":"prep"}. Confirm the saved brief again in this session.
   If only research is saved, use a fresh session. Read the listed snapshots and supply the missing brief in that turn.
   Stop if a plan already exists. Preserve it and resume the existing spec.
4. After brief approval send {"action":"research"}. Follow the research instructions it returns.
5. Offer to create here after research. Stop if the user wants to read first. When proceeding send {"action":"propose","files":[{"path":"CLAUDE.md","text":"..."},...]} with the full spec-relative draft.
   Follow create.md for the full draft. Keep approved decisions in the updated CLAUDE.md. Include design.md,
   technical.md, code-map.md, progress.md, ledger/INDEX.md and each phase file. Include pr-opening.md for code.
   List every phase once with open deliverables and explicit needs. Task phases use code: false without a PR group.
   For a correction, revise the brief with prep or the draft with propose and ask about the changed content.
6. After design, flow and phase agreement repeat the identical files with action "create".
7. Offer review once. For local-only work send {"action":"review","stage":"question"}.
   Only for an authorized project with docs on main and a local bare origin, use
   {"action":"publish-plan","stage":"question"} instead. Never use this for a board draft.
   Managed board creation uses plan-apply.ts. Leave ownership, tasks and gates intact.
8. If managed delivery is selected, use {"action":"publish-plan","stage":"deliver"} in that reply.
   After an interruption use stage "reconcile" to read back the same attempt without resending.
   Publication alone does not select review. Keep local offers local.
9. Only when review was selected, after any required delivery is verified, use
   {"action":"review","stage":"handoff"} in the selection turn. Never ask again.
   Stage "confirm" checks without launching. On missing acknowledgement use stage "reconcile".
   Keep the author loaded and idle after handoff. Only the initiating Codex host is supported.

Only the fresh reviewer may use the supplied --receiver command in this same isolated checkout.
Send {"action":"review","slots":[4]} with actual available capacity in place of 4.
For each delegate batch use native spawn_agent with fork_turns="none" and the exact task names and messages.
Wait for independent reports. Replay every attempted task_name as "sent" or "timeout" in attempted,
and append actual available capacity to slots for each new batch. Never replace a seat.
Replay the last batch without council until verify-council. Then supply council.questions and council.context
with phaseTable, graph, ledgerPaths, playbooks and lessons. Replay the five specialists without synthesis
until synthesize. Then supply synthesis.questions. Use [] only for no forks. At a decision return the question
verbatim, wait for the native reply and replay prior inputs. Wait for synthesize with verified rows before commit.
Follow native-review.md. For each rethink prefix the question with the role and “ — ”.
Use alternatives separated by “ or ” before the question mark. Keep the actual answer.
Submit synthesis.commit with path and text for the report plus edits, a path-sorted array of
{path,text} for all agreed prose, ledger and index changes. Omit edits when nothing changes.
Only committed confirms the local result. Keep local-only work local. No implementation.
Only for an authorized published file plan, use the original five arguments without --receiver.
In that same reviewer turn send {"action":"publish-review","stage":"deliver"} once.
Stop on refusal or uncertainty and leave the reviewer idle. Never resend.
A fresh independent root selecting the canonical skill with "review <spec>" may read with stage "reconcile".
This verifies the original attempt and returns the shared findings without repeating a send.`;

export function researchGuidance({ cwd, spec }: PlanningLocation) {
  const path = `docs/specs/${spec}/research/`;
  const dir = join(cwd, path);
  const snapshots = markdownFilesIn(dir);
  const lenses = prepLenses(dir, snapshots);
  const status = planningStatus(allowedStatuses(cwd), "draft");
  if (!status) return "Stop before proposing a plan. The project taxonomy allows neither draft nor active.";
  const missing = [
    !lenses.has("implementation") && "lens: implementation with a positive wave number",
    !lenses.has("craft") && "lens: craft",
  ].filter(Boolean);
  return [
    `Read and preserve the saved brief. Reuse existing findings in ${path} and keep earlier waves intact.`,
    missing.length
      ? `Add missing findings under ${path} as Markdown with frontmatter (${missing.join(" and ")}). Commit locally.`
      : "Both research lenses are present. No new research commit is required.",
    `Use status: ${status} in CLAUDE.md and follow .claude/taxonomy.md when present. Keep each design or outward gate open with a matching unchecked Gate: deliverable.`,
    "If the user asked for research only, stop. Otherwise, when the lock is complete and creation is undecided, ask exactly",
    createOffer(spec),
    "Follow create.md for the complete file set. Keep existing owner, schedule and relations. Never overwrite previous research.",
    'Run the lock check for both lenses before sending {"action":"propose","files":[...]} for design, flow and phase agreement. Offer creation here or stop after research.',
  ].join("\n");
}

// The native verifier matches the entire final answer. Never decorate a question.
function guidance(step: PlanningStep, message: string) {
  if (step.action === "research") return message + "\n" + researchGuidance(step);
  if (step.action === "create") return message + '\nNo review launched or plan published. Offer review once with {"action":"review","stage":"question"} or the scoped publish-plan question under managed policy. Stop if declined.';
  return message;
}

const blocked = { ok: false, reason: "Cannot verify the private planning step or installation. Preserve the pilot. See --help." } as const;

async function runPlanningRequest(args: string[], input: unknown): Promise<Result<string>> {
  try {
    if (isRecord(input) && input.action === "publish-review") return await requestReviewPublication(args, input);
    if (isRecord(input) && input.action === "publish-plan") return await requestPublication(args, input);
    if (isRecord(input) && input.action === "review") return await authorInvitation(args, input);
    const result = await withPlanningHost(args, scope => planningStep(scope, input), async (step, host) => {
      const outcome = await runAuthorReviewCycle(step, host);
      if (outcome.kind === "blocked") return outcome;
      if (outcome.kind !== "pending" || outcome.action !== step.action) return blocked;
      return { ok: true, value: guidance(step, outcome.message) } as const;
    });
    return result ?? blocked;
  } catch { return blocked; }
}

if (import.meta.main) {
  const args = Bun.argv.slice(2);
  if (args.length === 1 && args[0] === "--help") console.log(usage);
  else if (args.length === 2 && args[0] === "--receiver" && args[1]) {
    const result = await receivePlanningReview(args[1], parseJson(await Bun.stdin.text())).catch(() => undefined);
    console.log(JSON.stringify(result ?? { ...blocked, kind: "blocked" }));
    if (!result || result.kind === "blocked") process.exitCode = 1;
  }
  else if (args.length !== 5) {
    console.error(usage);
    process.exitCode = 1;
  } else {
    const result = await runPlanningRequest(args, parseJson(await Bun.stdin.text()));
    if (result.ok) console.log(result.value);
    else {
      console.error(result.reason);
      process.exitCode = 1;
    }
  }
}
