import { projectWaits } from "../plan/wait-graph";
import { loadNodes } from "../graph/nodes";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import { readTextIfExists } from "../core/files";
import { gitAt } from "../core/git";
import { NO_DEFAULT_BRANCH, defaultBranch } from "../core/run";
import { isoTimestamp } from "../core/schedule";
import { resolveSpec, type SpecFolder } from "../core/spec-folders";
import { planApply } from "../plan/apply";
import { hasBoardBanner, progressStub } from "../plan/banner";
import { boardBase } from "../plan/board-base";
import type { PhaseDoc } from "../plan/docs/phase-doc";
import { validateRecordDoc } from "../plan/kinds";
import { specFieldsFromFiles } from "../plan/upgrade";
import { specCardSeed } from "../cards/spec-card";
import { stampedBy } from "../sessions/facts";
import { isPlainObject } from "../record/document";
import { recordPortsOf } from "../sync/write-ports";
import type { RecordPort } from "../record/ref";
import { writeRecord, type StoreWrite } from "../record/write";
import { newSpecPlan } from "../plan/new-spec";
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
    const main = inputs && new Map([...inputs.states].map(([name, state]) => [name, { ...inputs.nodes.get(name)!, spec: state.spec }]));
    return showPlan(projectDir, spec, args.slice(2), deps, { plans, main, claims: inputs?.knownClaims }, nodes => planReadiness(projectDir, spec, observed, undefined, nodes));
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
  const { confirmed, line } = await saveRevision(projectDir, spec, preview, deps, also);
  return confirmed && isPlainObject(preview) ? [...whoWorksThere(gitAt(projectDir, deps.runner), preview, deps.env), line].join("\n") : line;
}

async function applyDraft(projectDir: string, folder: SpecFolder, draft: unknown, deps: JoinDeps): Promise<string> {
  const branch = defaultBranch(projectDir, deps.runner);
  if (!branch) return refused(NO_DEFAULT_BRANCH.replace("nothing pushed", "nothing written"));
  const git = gitAt(projectDir, deps.runner);
  const port = recordPortsOf(git, deps)?.port;
  if (!port) return refused("This repo has no origin; the board's record lives there.");
  const base = boardBase(git, branch, "a new plan");
  if (!base.ok) return refused(base.reason);
  const head = git.out(["rev-parse", "HEAD"]);
  if (!head.ok) return refused(head.reason);
  // The author normally edits the published prep stub locally. Only a
  // concurrent change on the default branch invalidates that starting point.
  const moved = git.run(["diff", "--quiet", head.value + "..." + base.value.tip, "--", folder.dir]);
  if (moved.code !== 0) return refused(`Check ${folder.name} on origin/${branch} for concurrent edits before applying the plan.`);
  const now = deps.now();
  const stamp = stampedBy(git, deps.env, projectDir, now);
  const planned = planApply(folder.name, draft, { joinedAt: isoTimestamp(now), joinedFrom: head.value }, "on-write");
  if ("problems" in planned) return refused(`The draft has problems: ${planned.problems.join("; ")}.`);
  const missing = planned.phases.filter((phase) => !existsSync(join(folder.dir, phase.file))).map((phase) => phase.file);
  if (missing.length > 0) return refused(`Write the phase files first: ${missing.join(", ")}.`);
  const claudeMd = readTextIfExists(join(folder.dir, "CLAUDE.md")) ?? "";
  const spec = { ...planned.spec, ...specFieldsFromFiles(claudeMd) };
  const card = specCardSeed(claudeMd, folder.name, readTextIfExists(join(folder.dir, "product-brief.md")));
  const files = projectWaits(loadNodes(projectDir));
  const create = newSpecPlan({ ...planned, spec, card }, "plan", files);
  const written = await writeRecord(confirmedByReading(port), stamp(create), { validate: validateRecordDoc });
  if (written.kind !== "landed") return writtenRefusal(folder.name, written);
  try {
    writeFileSync(join(folder.dir, "progress.md"), progressStub("", folder.name, isoTimestamp(now).slice(0, 10)), { flag: "wx" });
  } catch (cause) {
    return `plan: ${folder.name} landed on the board at ${written.tip}, but progress.md could not be created. Preserve local edits and reconcile before publishing. ${cause}`;
  }
  const created = `plan: ${folder.name} is on the board (${countsOf(planned.phases)}) · progress.md written`;
  const after = new Map([[folder.name, { spec, phases: planned.phases }]]);
  const readiness = await planReadiness(projectDir, folder.name, await observePlans(projectDir, deps, [folder.name]), after);
  return created + "\n" + readiness;
}

// A new plan is never queued. When the answer to its push got lost, origin is asked whether it has this very commit.
function confirmedByReading(port: RecordPort): RecordPort {
  return { ...port, push(commit, lease) {
    const result = port.push(commit, lease);
    if (result.kind !== "offline") return result;
    const tip = port.fetchTip();
    return tip.kind === "at" && tip.sha === commit ? { kind: "pushed" } : result;
  } };
}

function readDraft(path: string): { ok: true; value: unknown } | { ok: false; reason: string } {
  try {
    return { ok: true, value: JSON.parse(readFileSync(path, "utf8")) };
  } catch (cause) {
    return { ok: false, reason: `Can't read the draft ${path}: ${cause instanceof Error ? cause.message : String(cause)}.` };
  }
}

function writtenRefusal(spec: string, written: Exclude<StoreWrite, { kind: "landed" }>): string {
  if (written.kind === "unchanged") return refused(`${spec} is already on the board; change its plan with phase add / split / move / set / task.`);
  if (written.kind === "offline") return `plan: publication unconfirmed (${written.reason}). Check the board before retrying. No plan was queued.`;
  if (written.kind === "invalid") return refused(written.problems.join("; "));
  if (written.kind === "conflict") return refused(`${written.path} is already on the record.`);
  return refused(written.reason);
}

function countsOf(phases: readonly PhaseDoc[]): string {
  const tasks = phases.reduce((sum, phase) => sum + phase.tasks.length, 0);
  return `${phases.length} ${phases.length === 1 ? "phase" : "phases"}, ${tasks} ${tasks === 1 ? "task" : "tasks"}`;
}
