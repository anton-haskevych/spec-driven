import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import type { RuntimeBoardInputs } from "../board/load";
import { validHolder } from "../claims/managed-owner";
import { claimOriginKey } from "../claims/managed-store";
import { validClaimSha } from "../claims/remote-documents";
import { CLAIM_REFS, claimRef, type Holder } from "../claims/remote-payload";
import { pendingBoardChange } from "../close/board";
import { exactPhase } from "../context/select-phase";
import { renderStatusTable } from "../context/status-table";
import { readTextIfExists } from "../core/files";
import { gitAt, type Git } from "../core/git";
import { NETWORK } from "../core/remote-push";
import type { Result } from "../core/result";
import { systemRunner, type Runner } from "../core/run";
import { resolveSpec } from "../core/spec-folders";
import type { SpecState } from "../core/spec-state";
import { SPEC_NAME } from "../launch/title";
import { baseProject } from "../mainline/load";
import { planWriteProblem, type PlanSource } from "../plan/read-plans";
import { DEFAULT_SETTINGS, parseSettings, SETTINGS_FILE } from "../playbook/settings";
import { RECORD_REF } from "../record/layout";
import { recordViewOf } from "../record/read";
import { managedReaders, type ManagedReaderDeps } from "../runtime/codex/managed";
import { sameSession } from "../runtime/identity";
import type { RuntimeId, SessionRef, SessionSnapshot } from "../runtime/sessions";
import { withBoardLines } from "./context";
import { observedHere, statusClaims } from "./managed-status-claims";

interface Request {
  spec: string;
  phase?: string;
}

export interface ManagedStatusDeps {
  runner: Runner;
  own: SessionRef;
  holder: Holder;
  read(): Promise<Result<RuntimeBoardInputs>>;
  refreshSessions(): Promise<Result<SessionSnapshot>>;
}

interface Published {
  branch: string;
  head: string;
  dir: string;
}

const retry = { ok: false, reason: "status evidence changed or incomplete, refresh origin and native sessions before retrying" } as const;

function featureTip(git: Git, branch: string, checkout: string): Result<string> {
  const ref = "refs/heads/" + branch;
  const remote = git.out(["ls-remote", "--refs", "origin", ref], NETWORK);
  if (!remote.ok) return retry;
  const [head] = remote.value.split("\t");
  if (!head || !validClaimSha(head) || remote.value !== head + "\t" + ref) return retry;
  if (head !== checkout) {
    const fetched = git.out(["--no-replace-objects", "fetch", "-q", "--refmap=", "--no-write-fetch-head", "--no-prune",
      "--no-tags", "--no-recurse-submodules", "--no-auto-maintenance", "origin", head], NETWORK);
    if (!fetched.ok) return retry;
    const type = git.out(["--no-replace-objects", "cat-file", "-t", head]);
    if (!type.ok || type.value !== "commit") return retry;
  }
  return { ok: true, value: head };
}

async function published(git: Git, inputs: RuntimeBoardInputs): Promise<Result<Published>> {
  const { base, plans, worktrees, currentPath } = inputs;
  const trees = worktrees.filter((tree) => tree.path === currentPath);
  const tree = trees[0];
  if (!tree || trees.length !== 1 || tree.prunable || tree.detached || !tree.branch || !validClaimSha(tree.head)
    || base.fetch === "local" || !base.fetch.ok || !validClaimSha(base.sha) || !inputs.remoteDocuments) return retry;
  const main = await baseProject(git, base.sha);
  if (!main.ok) return main;
  const raw = readTextIfExists(join(main.value.dir, SETTINGS_FILE));
  const { settings, problems } = raw === undefined ? { settings: DEFAULT_SETTINGS, problems: [] } : parseSettings(raw);
  if (problems.length) return { ok: false, reason: "cannot verify published settings. " + problems.join(", ") };
  if (plans.record.kind === "read" && (!settings.board.record || !plans.record.live
    || plans.record.view.tip.kind !== "at" || !validClaimSha(plans.record.view.tip.sha))) return retry;
  if (settings.docs === "main" || tree.branch === base.branch)
    return { ok: true, value: { branch: base.branch, head: base.sha, dir: main.value.dir } };
  const tip = featureTip(git, tree.branch, tree.head);
  if (!tip.ok) return tip;
  const branch = await baseProject(git, tip.value);
  return branch.ok ? { ok: true, value: { branch: tree.branch, head: tip.value, dir: branch.value.dir } } : branch;
}

function publishedPlan(dir: string, plans: PlanSource, { spec, phase }: Request): Result<SpecState> {
  const problem = planWriteProblem(dir, plans, spec);
  if (problem) return { ok: false, reason: problem };
  const folder = resolveSpec(dir, spec);
  if (typeof folder === "string") return { ok: false, reason: folder };
  const state = plans.state(folder);
  if (!state.hasProgress || (phase !== undefined && !exactPhase(state.phases, phase)))
    return { ok: false, reason: "published plan or requested phase missing or ambiguous" };
  return { ok: true, value: state };
}

function current(git: Git, inputs: RuntimeBoardInputs, source: Published, origin: string): boolean {
  const { base, plans, worktrees, currentPath } = inputs;
  const tips = ["ref: refs/heads/" + base.branch + "\tHEAD", base.sha + "\tHEAD"];
  const extra = source.branch === base.branch ? [] : ["refs/heads/" + source.branch];
  if (extra.length) tips.push(source.head + "\t" + extra[0]);
  const tip = recordViewOf(plans.record)?.tip;
  if (tip?.kind === "at") tips.push(tip.sha + "\t" + RECORD_REF);
  for (const { document: { claim }, sha } of inputs.remoteDocuments ?? [])
    tips.push(sha + "\t" + claimRef(claim.spec, claim.phase));
  const listed = git.out(["ls-remote", "--symref", "origin", "HEAD", ...extra, RECORD_REF, CLAIM_REFS + "/*"], NETWORK);
  const checked = claimOriginKey(git);
  const tree = worktrees.find((tree) => tree.path === currentPath);
  const head = git.out(["rev-parse", "HEAD"]);
  const branch = git.out(["symbolic-ref", "-q", "HEAD"]);
  return listed.ok && isDeepStrictEqual(tips.sort(), listed.value.split("\n").sort())
    && checked.ok && checked.value === origin && head.ok && head.value === tree?.head
    && branch.ok && branch.value === "refs/heads/" + tree.branch;
}

export async function managedStatus(cwd: string, request: Request, deps: ManagedStatusDeps): Promise<Result<string>> {
  try {
    const { spec, phase } = request;
    const actor = structuredClone({ own: deps.own, holder: deps.holder });
    if (typeof spec !== "string" || !SPEC_NAME.test(spec) || !validHolder(actor.holder)) return retry;
    const git = gitAt(cwd, deps.runner);
    const origin = claimOriginKey(git);
    if (!origin.ok || !origin.value) return retry;
    const observed = await deps.read();
    if (!observed.ok) return observed;
    const inputs = observed.value;
    const { plans } = inputs;
    if (inputs.currentPath !== cwd || inputs.thisHost !== actor.holder.host || !observedHere(inputs.snapshot, actor.own, cwd)) return retry;
    if (plans.pending) return { ok: false, reason: "reconcile queued board changes before reading shared status" };
    const source = await published(git, inputs);
    if (!source.ok) return source;
    const { branch, head, dir } = source.value;
    const plan = publishedPlan(dir, plans, { spec, phase });
    const fresh = await deps.refreshSessions();
    if (!fresh.ok) return fresh;
    if (!observedHere(fresh.value, actor.own, cwd) || !current(git, inputs, source.value, origin.value)
      || !isDeepStrictEqual(actor, { own: deps.own, holder: deps.holder })) return retry;
    if (!plan.ok) return plan;
    const state = plan.value;
    const claims = statusClaims(git, spec, inputs, fresh.value, actor, origin.value);
    if (!claims.ok) return claims;
    const pending = pendingBoardChange(git, spec, recordViewOf(plans.record));
    if (!pending.ok) return pending;
    if (pending.value) return { ok: false, reason: "reconcile board change #" + pending.value.n + " (" + pending.value.state + ")" };
    const lines = ["Read only · origin/" + branch + " at " + head.slice(0, 12) + " · local edits excluded.",
      ...claims.value, "", renderStatusTable(state)];
    const body = withBoardLines(plans, state.spec, lines.join("\n"), { observer: actor.own });
    return { ok: true, value: '<spec-pack spec="' + spec + '" mode="status">\n' + body + "\n</spec-pack>" };
  } catch { return retry; }
}

export async function runManagedStatus(cwd: string, runtime: RuntimeId, request: Request,
  binding?: { own: SessionRef; common: string; deps: ManagedReaderDeps }): Promise<Result<string>> {
  const target = { ...request };
  const native = await managedReaders(cwd, runtime, binding?.deps);
  if (!native.ok) return native;
  if (binding && (!sameSession(binding.own, native.value.own) || binding.common !== native.value.common)) return retry;
  return managedStatus(cwd, target, { ...native.value, runner: binding?.deps.runner ?? systemRunner });
}
