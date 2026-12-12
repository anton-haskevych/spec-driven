import { hostname } from "node:os";
import { isDeepStrictEqual } from "node:util";
import { claimOriginKey } from "../claims/managed-store";
import { validClaimSha } from "../claims/remote-documents";
import { gitAt, runnerName, type Git } from "../core/git";
import { recordPortsOf } from "../core/git-seams";
import { NETWORK } from "../core/remote-push";
import type { Result } from "../core/result";
import { boardBase } from "../plan/board-base";
import { DEFAULT_PR_GROUP, missingPrDocs, prBranch, prGroupOf } from "../plan/docs/pr-doc";
import { isLaneGroup } from "../plan/docs/spec-branch-rules";
import { prDocsFolder, specDocPath, validateRecordDoc } from "../plan/kinds";
import { prObservedOf } from "../plan/pr-observed";
import { prSyncPlan, readSpecPrDocs, staleForDoc, type PrObserved } from "../plan/pr-sync";
import { failureOf, gitAncestry } from "../plan/pr-sync-send";
import { readWritablePlan } from "../plan/state-source";
import { loadSettings } from "../playbook/settings";
import { prState, summarizeChecks } from "../pr/checks/checks";
import type { PrView } from "../pr/checks/types";
import { isPlainObject } from "../record/document";
import { RECORD_LAYOUT } from "../record/layout";
import { recordLayout, type RecordView } from "../record/view";
import { writeRecord, type RecordPlan } from "../record/write";
import type { SessionRef } from "../runtime/sessions";
import { boardWriter, type BoardSession } from "../sessions/board-writer";
import { treeFolder } from "../sessions/facts";
import { readSessionDoc, sessionDocPath } from "../sessions/session-doc";
import { canStamp } from "../sessions/stamp";
import type { FieldWriteDeps, FieldWritten } from "./spec-field-write";

export interface PrSyncRequest {
  action: "pr-sync";
  spec: string;
  group: string;
  number: number;
  headRefOid: string;
}

export interface PrEvidence {
  originKey: string;
  headOriginKey: string;
  authorization: "allowed" | "held" | "denied";
  view: PrView;
}

export interface PrSyncDeps extends FieldWriteDeps {
  boardSession: BoardSession;
  readPr(branch: string): Result<PrEvidence>;
}

type Written = Extract<FieldWritten, { kind: "landed" | "unchanged" }>;

interface Target {
  request: PrSyncRequest;
  originKey: string;
  branch: string;
  base: string;
  main: string;
  external: readonly string[];
}

async function resolveTarget(git: Git, request: PrSyncRequest): Promise<Result<Target>> {
  const origin = claimOriginKey(git);
  const remote = git.out(["symbolic-ref", "--short", "refs/remotes/origin/HEAD"]);
  if (!origin.ok || !origin.value || !remote.ok || !remote.value.startsWith("origin/"))
    return { ok: false, reason: "PR sync requires a verified origin, default branch and user" };
  const base = remote.value.slice("origin/".length);
  const project = await boardBase(git, base, "PR sync");
  if (!project.ok) return project;
  const external = loadSettings(project.value.projectDir).checks.external;
  return { ok: true, value: { request, originKey: origin.value, branch: prBranch(request.spec, request.group),
    base, main: project.value.tip, external } };
}

function observe(target: Target, deps: Pick<PrSyncDeps, "readPr">): Result<{ seen: PrObserved; evidence: PrEvidence }> {
  const { request, branch, base, originKey, external } = target;
  let result: Result<PrEvidence>;
  try { result = structuredClone(deps.readPr(branch)); }
  catch { return { ok: false, reason: "PR observation unavailable" }; }
  if (!result.ok) return result;
  const evidence = result.value;
  const { view } = evidence;
  if (evidence.authorization !== "allowed" || evidence.originKey !== originKey || evidence.headOriginKey !== originKey ||
    view.headRefName !== branch || view.baseRefName !== base || view.number !== request.number || view.headRefOid !== request.headRefOid)
    return { ok: false, reason: "PR repository, branch, number, head or permission changed" };
  if (!["OPEN", "CLOSED", "MERGED"].includes(view.state) || typeof view.isDraft !== "boolean" ||
    (view.state === "OPEN" && (!["UNKNOWN", "MERGEABLE", "CONFLICTING"].includes(view.mergeable) || view.closedAt)) ||
    (view.state === "MERGED" ? !view.mergeCommit || !validClaimSha(view.mergeCommit) : view.mergeCommit !== undefined) ||
    (view.state !== "OPEN" && (!view.closedAt || !Number.isFinite(Date.parse(view.closedAt)))))
    return { ok: false, reason: "incomplete PR state" };
  const state = prState(view, summarizeChecks(view.checks, external));
  return { ok: true, value: { evidence, seen: prObservedOf(view, state === "unknown" ? undefined : state === "green") } };
}

type Registration = { ref: SessionRef; host: string; who: string; tree: string };

function registered(view: RecordView, facts: Registration, spec: string, now: Date) {
  const session = readSessionDoc(view.doc(sessionDocPath(facts.ref))).doc;
  if (session?.spec === spec && session.tree === facts.tree && canStamp(view, facts, now)) return session;
}

export async function previewManagedPrSync(git: Git, request: PrSyncRequest, view: RecordView, facts: Registration,
  now: Date, readPr: PrSyncDeps["readPr"]) {
  const session = registered(view, facts, request.spec, now);
  if (!session) return { ok: false, reason: "current session registration on this spec required" } as const;
  const target = await resolveTarget(git, request);
  if (!target.ok) return target;
  const observation = observe(target.value, { readPr });
  if (!observation.ok) return observation;
  const { seen, evidence } = observation.value;
  const edit = syncAtTip(git, target.value, view, view, seen);
  if ("refused" in edit) return { ok: false, reason: edit.refused } as const;
  return { ok: true, value: { target: target.value, session, evidence, edit } } as const;
}

export async function writeManagedPrSync(dir: string, input: PrSyncRequest, deps: PrSyncDeps): Promise<Result<Written>> {
  const request = structuredClone(input);
  const { spec, group, number, headRefOid } = request;
  const keys = ["generation", "action", "spec", "group", "number", "headRefOid"];
  if (!deps.boardSession || !deps.readPr || request.action !== "pr-sync" || Object.keys(request).some((k) => !keys.includes(k)) ||
    ![spec, group].every((name) => typeof name === "string" && /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(name)) ||
    !Number.isSafeInteger(number) || number < 1 || typeof headRefOid !== "string" || !validClaimSha(headRefOid))
    return { ok: false, reason: "PR sync requires a managed session, reader and exact target" };
  const writer = boardWriter(deps);
  if (!writer.ref || writer.problem) return { ok: false, reason: writer.problem ?? "unknown board writer" };
  const ref = structuredClone(writer.ref);
  const git = gitAt(dir, deps.runner);
  const user = runnerName(git);
  if (!user.ok) return { ok: false, reason: "PR sync requires a verified origin, default branch and user" };
  const resolved = await resolveTarget(git, request);
  if (!resolved.ok) return resolved;
  const target = resolved.value;
  const facts = { ref, host: hostname(), who: user.value, tree: treeFolder(git, dir) };
  const port = recordPortsOf(git, deps)?.port;
  if (!port) return { ok: false, reason: "no board record port" };

  let seen: PrObserved | undefined;
  let before: RecordView | undefined;
  const verify = (): Result<true> => {
    const identity = boardWriter(deps);
    if (identity.problem || !isDeepStrictEqual(identity.ref, ref))
      return { ok: false, reason: identity.problem ?? "board session changed" };
    const key = claimOriginKey(git);
    const who = runnerName(git);
    if (!key.ok || key.value !== target.originKey || !who.ok || who.value !== facts.who)
      return { ok: false, reason: "PR origin or writer changed" };
    return { ok: true, value: true };
  };
  const initial = verify();
  if (!initial.ok) return initial;
  const plan: RecordPlan = (view) => {
    const held = verify();
    if (!held.ok) return { refused: held.reason };
    const path = sessionDocPath(ref);
    if (!registered(view, facts, spec, deps.now()))
      return { refused: "current session registration on this spec required" };
    before ??= view;
    if ([path, specDocPath(spec)].some((p) => view.version(p) !== before?.version(p)))
      return { refused: "session or spec changed since observation" };
    const current = observe(target, deps);
    if (!current.ok) return { refused: current.reason };
    seen ??= current.value.seen;
    if (!isDeepStrictEqual(current.value.seen, seen)) return { refused: "PR changed since observation" };
    const edit = syncAtTip(git, target, view, before, seen);
    if ("unchanged" in edit) {
      const stillHeld = verify();
      if (!stillHeld.ok) return { refused: stillHeld.reason };
    }
    return edit;
  };
  const boardSession: BoardSession = { ...deps.boardSession, verifyLease() {
    const held = verify();
    if (!held.ok) return held;
    const latest = git.out(["ls-remote", "--symref", "origin", "HEAD"], NETWORK);
    if (!latest.ok || latest.value !== "ref: refs/heads/" + target.base + "\tHEAD\n" + target.main + "\tHEAD")
      return { ok: false, reason: "board default branch or settings changed" };
    const fresh = observe(target, deps);
    if (!fresh.ok) return fresh;
    if (!isDeepStrictEqual(fresh.value.seen, seen)) return { ok: false, reason: "PR changed before push" };
    return verify();
  } };
  const written = await writeRecord(port, plan, { boardSession, validate: validateRecordDoc });
  if (written.kind === "landed") return { ok: true, value: { kind: "landed", sha: written.tip, notes: [] } };
  if (written.kind === "unchanged") return { ok: true, value: { kind: "unchanged", notes: [] } };
  return { ok: false, reason: failureOf(written) ?? "cannot verify PR sync" };
}

function syncAtTip(git: Git, target: Target, view: RecordView, before: RecordView, seen: PrObserved): ReturnType<RecordPlan> {
  const { request: { spec, group }, branch } = target;
  const plan = readWritablePlan(view, spec);
  if (recordLayout(view) !== RECORD_LAYOUT || !plan || plan.spec.layout !== RECORD_LAYOUT)
    return { refused: "current joined board layout required" };
  const docs = readSpecPrDocs(view, spec);
  const doc = docs.find((d) => d.group === group);
  if (!doc || doc.branch !== branch || docs.filter((d) => d.branch === branch).length !== 1 ||
    docs.length !== view.paths().filter((p) => p.startsWith(prDocsFolder(spec))).length ||
    missingPrDocs(spec, plan.phases, (g) => docs.some((d) => d.group === g)).length)
    return { refused: "missing, ambiguous or unreadable PR group" };
  if (isLaneGroup(plan.spec.specBranch, group) || (doc.number !== undefined && doc.number > seen.number) ||
    (doc.number === seen.number && doc.state === "merged" && seen.state !== "merged"))
    return { refused: "PR is stale or belongs to a spec branch lane" };
  const cut = plan.spec.specBranch;
  if (cut && group === DEFAULT_PR_GROUP) {
    const raw = view.doc(specDocPath(spec));
    if (!isPlainObject(raw) || !isDeepStrictEqual(raw.specBranch, cut) || !validClaimSha(cut.cutFrom) ||
      ((seen.state === "merged" || seen.state === "closed") && (!cut.cutAt || !Number.isFinite(Date.parse(cut.cutAt)))))
      return { refused: "cannot verify spec branch cut" };
  } else if (!plan.phases.some((phase) => phase.code && prGroupOf(phase) === group))
    return { refused: "PR group no longer belongs to this plan" };
  const ancestor = gitAncestry(git);
  if (staleForDoc(plan.spec, doc, seen, ancestor)) return { refused: "PR predates the spec branch" };
  return prSyncPlan([{ spec, seen }], ancestor, before)(view);
}
