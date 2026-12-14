import { join, relative } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { claimOriginKey } from "../../claims/managed-store";
import { originClaimListing } from "../../claims/origin-claims";
import { readClaimDocuments } from "../../claims/read-documents";
import { CLAIM_REFS } from "../../claims/remote-payload";
import { decodeOriginClaimListing } from "../../claims/remote-read";
import { claimsDir } from "../../claims/store";
import { verifyJoinRefs } from "../../commands/managed-join";
import { committedDocuments } from "../../commands/managed-pickup";
import type { Git } from "../../core/git";
import { needsCycle } from "../../core/phase-edges";
import { resolveSpec } from "../../core/spec-folders";
import { hasBoardBanner } from "../../plan/banner";
import { boardBase } from "../../plan/board-base";
import type { PhaseDoc } from "../../plan/docs/phase-doc";
import { prGroupOf } from "../../plan/docs/pr-doc";
import { specPlanProblems } from "../../plan/docs/spec-plan";
import { readSpecPrDocs } from "../../plan/pr-sync";
import { phaseDocDone, readWritablePlan, type JoinedPlan } from "../../plan/state-source";
import { SETTINGS_FILE } from "../../playbook/settings";
import { openQuestionOn } from "../../questions/on-phase";
import { gitRecordPort } from "../../record/ref";
import { openRecordView, viewWith } from "../../record/view";
import { CLAUDE_CODE_SOURCE, readSessionDoc, SESSIONS_FOLDER } from "../../sessions/session-doc";
import { clearQueue } from "./field-request-guard";
import type { PlanScope } from "./paired-plan";

const stale = { ok: false, reason: "Verify the published phase files, current dependencies and unclaimed plan before editing." } as const;

export function unclaimed(git: Git, spec: string) {
  const dir = claimsDir(git);
  if (!dir.ok) return false;
  const local = readClaimDocuments(dir.value, CLAUDE_CODE_SOURCE);
  const listing = originClaimListing(git, { remote: "origin", refs: CLAIM_REFS });
  if (!local.ok || !listing.ok || local.value.some(row => row.claim.spec === spec)) return false;
  const remote = decodeOriginClaimListing(listing.value, () => CLAUDE_CODE_SOURCE);
  return remote.ok && !remote.value.some(row => row.document.claim.spec === spec);
}

export function dependencies(plan: JoinedPlan, phase: JoinedPlan["phases"][number]) {
  const rows = new Map(plan.phases.map(p => [p.id, p]));
  const refs = [...new Set([...phase.needs, ...phase.needsDeployed ?? [], ...phase.sameFilesAs ?? []])];
  if (refs.some(id => id === phase.id || !rows.has(id))) return;
  const cycle = needsCycle(id => {
    const item = rows.get(id);
    if (item) return [...item.needs, ...item.needsDeployed ?? []];
  }, phase.id);
  if (!cycle) return refs.map(id => ({ id, title: rows.get(id)!.title }));
}

type TaskEdit = Extract<PlanScope["operation"], { command: "task" | "move" }>;
type TaskChange = { id: string; text: string; from?: { id: string; title: string; file: string } };

function taskChanges(plan: JoinedPlan, phase: PhaseDoc, operation: TaskEdit): TaskChange[] | undefined {
  const prior = plan.phases.find(row => row.id === phase.id);
  const open = (row: PhaseDoc) => !phaseDocDone(row) && !row.gate && !row.parks?.length && !openQuestionOn(plan, row.id);
  if (!prior || !open(prior) || !isDeepStrictEqual(phase.tasks.slice(0, prior.tasks.length), prior.tasks)) return;
  const added = phase.tasks.slice(prior.tasks.length);
  if (!added.length) return;
  if (operation.command === "task") {
    if (operation.intent.action !== "add" || !isDeepStrictEqual(added.map(t => t.text), operation.intent.texts)
      || added.some(t => prior.tasks.some(old => old.text === t.text))) return;
    return added.map(({ id, text }) => ({ id, text }));
  }
  if (!isDeepStrictEqual(added.map(t => t.id), operation.intent.tasks)) return;
  const changes: TaskChange[] = [];
  for (const task of added) {
    const source = plan.phases.find(row => row.tasks.some(t => t.id === task.id));
    if (!source || source.id === phase.id || !open(source) || !dependencies(plan, source)
      || (operation.intent.from && operation.intent.from !== source.id)
      || !isDeepStrictEqual(source.tasks.find(t => t.id === task.id), task)) return;
    const { id, title, file } = source;
    changes.push({ id: task.id, text: task.text, from: { id, title, file } });
  }
  return changes;
}

export async function phaseSource(git: Git, scope: PlanScope, published?: (file: string) => string | undefined) {
  const { operation, cwd, common } = scope;
  if (scope.runtime !== "codex" || operation.action !== "plan") return stale;
  const { spec } = operation.intent;
  const port = gitRecordPort(git);
  const view = port && openRecordView(port, { kind: "at", sha: operation.expectedTip });
  if (!view?.ok || view.value.paths().some(path => path.startsWith(SESSIONS_FOLDER)
    && (readSessionDoc(view.value.doc(path)).doc?.spec ?? spec) === spec)) return stale;
  const before = readWritablePlan(view.value, spec);
  const after = readWritablePlan(viewWith(view.value, scope.transition.changes), spec);
  if (!before || !after || specPlanProblems(after.spec, after.phases).length) return stale;
  const added = after.phases.filter(p => !before.spec.phases.includes(p.id));
  const target = operation.command === "add" ? added[0]?.id
    : operation.command === "split" ? operation.intent.id : operation.command === "move" ? operation.intent.to : operation.intent.phase;
  const phase = after.phases.find(p => p.id === target);
  if (!phase) return stale;
  const previous = before.phases.find(p => p.id === phase.id);
  if (previous && phaseDocDone(previous)) return stale;
  const batch = operation.command === "task" || operation.command === "move";
  const tasks = batch ? taskChanges(before, phase, operation) : undefined;
  if (batch && !tasks) return stale;
  const split = operation.command === "split";
  if (split && (!previous || previous.gate || previous.parks?.length || openQuestionOn(before, previous.id)
    || added.length !== operation.intent.titles.length || added.some(part => !dependencies(after, part)))) return stale;
  const refs = dependencies(after, phase);
  if (!refs || (previous && !dependencies(before, previous))) return stale;
  if (previous && previous.pr !== phase.pr) {
    const groups = [prGroupOf(previous), prGroupOf(phase)];
    if (readSpecPrDocs(view.value, spec).some(doc => groups.includes(doc.group) && doc.state !== "not-opened")) return stale;
  }
  const folder = resolveSpec(cwd, spec);
  const branch = git.out(["symbolic-ref", "--short", "refs/remotes/origin/HEAD"]);
  const origin = claimOriginKey(git);
  if (typeof folder === "string" || !origin.ok || !origin.value || !branch.ok || !branch.value.startsWith("origin/")) return stale;
  const defaultBranch = branch.value.slice(7);
  const originKey = origin.value;
  const base = await boardBase(git, defaultBranch, "a phase change");
  if (!base.ok) return base;
  const main = base.value.tip;
  const path = (file: string) => relative(cwd, join(folder.dir, file));
  const progress = join(folder.dir, "progress.md");
  const paths = [SETTINGS_FILE, path("CLAUDE.md"), ...after.phases.map(p => path(p.file)), ...(published ? [] : [path("progress.md")])];
  const required = [...new Set([path(phase.file), ...(split ? added.map(row => path(row.file)) : []),
    ...(tasks ?? []).flatMap(task => task.from ? [path(task.from.file)] : [])])];
  const read = (file: string) => {
    if (file !== progress || !clearQueue(common) || !unclaimed(git, spec)
      || !verifyJoinRefs(git, { defaultBranch, originKey }, main).ok) return;
    const staged = git.run(["--no-replace-objects", "--literal-pathspecs", "diff", "--cached", "--quiet", "--no-ext-diff",
      "--no-textconv", main, "--", ...paths]);
    if (staged.code || staged.stderr) return;
    const docs = committedDocuments(git, cwd, main, paths);
    if (!docs || required.some(file => !docs.get(file)?.trim())) return;
    const text = published ? published(file) : docs.get(path("progress.md"));
    if (text && hasBoardBanner(text)) return text;
  };
  if (!read(progress)) return { ok: false, reason: "Confirm that " + required.join(", ")
    + " and the plan files match origin/" + defaultBranch + " and that the spec has no claims or pending work." } as const;
  const details = { id: phase.id, title: phase.title, file: path(phase.file), defaultBranch, main, refs, order: after.spec.phases,
    ...(tasks && { tasks }),
    ...(split && { parts: [phase, ...added].map(row => ({ id: row.id, title: row.title, file: path(row.file),
      tasks: row.tasks.map(({ id, text }) => ({ id, text })) })) }),
    ...(previous && { previous: { title: previous.title, needs: previous.needs, needsDeployed: previous.needsDeployed,
      sameFilesAs: previous.sameFilesAs, gate: previous.gate, pr: previous.pr, outcome: previous.outcome } }) };
  return { ok: true, details, read, current: () => !!read(progress) } as const;
}

export type PhaseSource = Extract<Awaited<ReturnType<typeof phaseSource>>, { ok: true }>["details"];
