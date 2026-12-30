import { projectWaits } from "../plan/wait-graph";
import { loadSpecsAround, wordsIn } from "../mainline/load-specs";
import { FILES_ONLY, readPlansAt } from "../plan/read-plans";
import { isDeepStrictEqual } from "node:util";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import { readTextIfExists } from "../core/files";
import { gitAt } from "../core/git";
import { NO_DEFAULT_BRANCH } from "../mainline/default-branch";
import { isoTimestamp } from "../core/schedule";
import { resolveSpec, type SpecFolder } from "../core/spec-folders";
import { planApply } from "../plan/apply";
import { hasBoardBanner, progressStub } from "../plan/banner";
import { boardBaseHere } from "../plan/board-base";
import type { PhaseDoc } from "../plan/docs/phase-doc";
import { readRequested, named, uncovered } from "../plan/requested";
import { specFieldsFromFiles } from "../plan/upgrade";
import { specCardSeed } from "../cards/spec-card";
import { isPlainObject } from "../record/document";
import type { RecordPlan } from "../record/write";
import { asSaved, recordWorld, type RecordWorld } from "../plan/record-send";
import { saveOrBegin, type SavedOrBegun } from "../plan/save-or-begin";
import { deliveredNewPlan, shownNewPlan, withKnownWaits, type NewPlan } from "../plan/saved-new-plan";
import { systemJoinDeps, type JoinDeps } from "./join";
import { planReadiness } from "./crew/proposed-readiness";
import { observePlans } from "./crew/observe-plans";
import { showPlan } from "../plan/revision/view";
import { prepareRevision } from "../plan/revision/preview";
import { readAssignments } from "../plan/revision/assignments";
import { saveRevision } from "../plan/revision/save";
import { whoWorksThere } from "./who-works-there";
import { revisionOptions } from "../plan/revision-scope";

export const PLAN_USAGE = "plan apply <spec> --file <draft.json>";

const refused = (reason: string) => `plan: refused, nothing written. ${reason}`;

export async function planCommand(projectDir: string, args: readonly string[], deps: JoinDeps = systemJoinDeps()): Promise<string> {
  const [action, spec, flag, file, ...extra] = args;
  if (action === "show" && spec) {
    const observed = await observePlans(projectDir, deps, [spec]);
    const { board, plans } = observed;
    const inputs = board.ok ? board.value.inputs : undefined;
    return showPlan(projectDir, spec, args.slice(2), deps, { plans, claims: inputs?.knownClaims }, nodes => planReadiness(projectDir, spec, observed, undefined, nodes));
  }
  if (action === "revise" && spec && flag === "--file" && file) {
    const { apply, also } = revisionOptions(extra);
    if (!also) return refused("Invalid scope");
    const draft = readDraft(isAbsolute(file) ? file : join(projectDir, file));
    if (!draft.ok) return refused(draft.reason);
    try {
      if (apply) return await applyRevision(projectDir, spec, draft.value, deps, also);
      const observed = await observePlans(projectDir, deps, [spec, ...also]);
      const { after, preview, nodes } = prepareRevision(projectDir, spec, draft.value, deps, also, observed.plans);
      const readiness = await planReadiness(projectDir, spec, observed, after, nodes);
      const { rows, warnings } = readAssignments(gitAt(projectDir, deps.runner));
      return JSON.stringify({ ...preview, assignments: rows.filter(row => row.spec === spec || also.includes(row.spec)), warnings, readiness });
    }
    catch (error) { return apply ? "plan: " + String(error) + ". Preserve the preview and check publication." : refused(String(error)); }
  }
  if (action !== "apply" || spec === undefined || flag !== "--file" || file === undefined || extra.length > 0) return `usage: ${PLAN_USAGE}`;
  const folder = resolveSpec(projectDir, spec);
  if (typeof folder === "string") return `plan: ${folder}`;
  const progress = readTextIfExists(join(folder.dir, "progress.md"));
  if (progress !== undefined) return refused(hasBoardBanner(progress)
    ? `${spec} already has progress.md pointing to the board. Check the existing plan before editing it.`
    : `${spec} already has progress.md: a spec on files goes on the board with join ${spec}.`);
  const draft = readDraft(isAbsolute(file) ? file : join(projectDir, file));
  if (!draft.ok) return refused(draft.reason);
  return applyDraft(projectDir, folder, draft.value, deps);
}

// Who works there is read after the save, also when a retry only finds that it arrived.
async function applyRevision(projectDir: string, spec: string, preview: unknown, deps: JoinDeps, also: string[]): Promise<string> {
  const { saved, line } = await saveRevision(projectDir, spec, preview, deps, also);
  return saved && isPlainObject(preview) ? [...whoWorksThere(gitAt(projectDir, deps.runner), preview, deps.env), line].join("\n") : line;
}

async function applyDraft(projectDir: string, folder: SpecFolder, draft: unknown, deps: JoinDeps): Promise<string> {
  const world = recordWorld(projectDir, { ...deps, env: deps.env ?? {} }), { git, defaultBranch: branch, now } = world, { name } = folder;
  if (!branch) return refused(NO_DEFAULT_BRANCH.replace("nothing pushed", "nothing written"));
  if (!world.port) return refused("This repo has no origin; the board's record lives there.");
  const base = boardBaseHere(git, branch);
  if (!base.ok) return refused(base.reason);
  const head = git.out(["rev-parse", "HEAD"]);
  if (!head.ok) return refused(head.reason);
  // The author normally edits the published prep stub locally. Only a
  // concurrent change on the default branch invalidates that starting point.
  const moved = git.run(["diff", "--quiet", head.value + "..." + base.value.tip, "--", folder.dir]);
  if (moved.code !== 0) return refused(`Check ${name} on origin/${branch} for concurrent edits before applying the plan.`);
  const planned = planApply(name, draft, { joinedAt: isoTimestamp(now), joinedFrom: head.value }, "on-write");
  if ("problems" in planned) return refused(`The draft has problems: ${planned.problems.join("; ")}.`);
  const { phases } = planned;
  const missing = phases.filter((phase) => !existsSync(join(folder.dir, phase.file))).map((phase) => phase.file);
  if (missing.length > 0) return refused(`Write the phase files first: ${missing.join(", ")}.`);
  const claudeMd = readTextIfExists(join(folder.dir, "CLAUDE.md")) ?? "";
  const plan = { ...planned.spec, ...specFieldsFromFiles(claudeMd) };
  const there = readPlansAt(projectDir, deps, now).joined(name);
  // An earlier try saved it and ended before it wrote progress.md.
  const wasSaved = there !== undefined && isDeepStrictEqual(there.phases, phases);
  if (there && !wasSaved) return refused(`${name} is already on the board; change its plan with phase add / split / move / set / task.`);
  const unplanned = wasSaved ? undefined : requestProblem(claudeMd, phases);
  if (unplanned) return refused(unplanned);
  const written = wasSaved ? undefined : await savePlan(projectDir, world, { spec: name, plan, phases, card: specCardSeed(claudeMd, name, readTextIfExists(join(folder.dir, "product-brief.md"))) }, draft, deps);
  if (written && written.kind !== "saved" && written.kind !== "landed") return writtenRefusal(name, written);
  try {
    writeFileSync(join(folder.dir, "progress.md"), progressStub("", name, isoTimestamp(now).slice(0, 10)), { flag: "wx" });
  } catch (cause) {
    return `plan: ${name} is on the board, but progress.md could not be created. Preserve local edits and reconcile before publishing. ${cause}`;
  }
  const created = `plan: ${name} is on the board (${countsOf(phases)}) · progress.md written`;
  const after = new Map([[name, { spec: plan, phases }]]);
  const readiness = await planReadiness(projectDir, name, await observePlans(projectDir, deps, [name]), after);
  return (written?.kind === "saved" ? asSaved(created) : created) + "\n" + readiness;
}

// The guide names what the user asked for. A plan that starts without a task for it loses it before anybody looks.
function requestProblem(guide: string, phases: readonly PhaseDoc[]): string | undefined {
  const { requests, problems } = readRequested(guide), missing = uncovered(requests, phases);
  if (problems.length) return `${problems.join("; ")}.`;
  return missing.length ? `No task delivers ${named(requests, missing)}. Put the label on the task that does, such as "Compare both and recommend one [D1]".` : undefined;
}

function savePlan(projectDir: string, world: RecordWorld, saved: NewPlan, draft: unknown, deps: JoinDeps) {
  const files = projectWaits(loadSpecsAround(projectDir, [saved.spec], FILES_ONLY, deps.runner, wordsIn(draft)).nodes);
  const checked = (plan: RecordPlan) => withKnownWaits(plan, saved, files);
  return saveOrBegin(world, "newPlan", saved, { shown: checked(shownNewPlan(saved)), delivered: checked(deliveredNewPlan(saved)) });
}

function readDraft(path: string): { ok: true; value: unknown } | { ok: false; reason: string } {
  try {
    return { ok: true, value: JSON.parse(readFileSync(path, "utf8")) };
  } catch (cause) {
    return { ok: false, reason: `Can't read the draft ${path}: ${cause instanceof Error ? cause.message : String(cause)}.` };
  }
}

function writtenRefusal(spec: string, written: Exclude<SavedOrBegun, { kind: "saved" | "landed" }>): string {
  switch (written.kind) {
    case "unchanged": return refused(`${spec} is already on the board.`);
    case "offline": return `plan: publication unconfirmed (${written.reason}). This project has no board yet, so nothing was saved here. Check the board before retrying.`;
    case "invalid": return refused(written.problems.join("; "));
    case "conflict": return refused(`${written.path} is already on the record.`);
    case "refused": case "failed": return refused(written.reason);
  }
}

function countsOf(phases: readonly PhaseDoc[]): string {
  const tasks = phases.reduce((sum, phase) => sum + phase.tasks.length, 0);
  return `${phases.length} ${phases.length === 1 ? "phase" : "phases"}, ${tasks} ${tasks === 1 ? "task" : "tasks"}`;
}
