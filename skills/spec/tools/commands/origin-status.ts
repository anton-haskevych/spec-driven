import { readHolder } from "../claims/read-holder";
import { isDeepStrictEqual } from "node:util";
import { hostname } from "node:os";
import { loadRuntimeBoardInputs, type RuntimeBoardInputs } from "../board/load";
import { validHolder } from "../claims/managed-owner";
import { claimOriginKey } from "../claims/managed-store";
import { validClaimSha } from "../claims/remote-documents";
import { CLAIM_REFS, claimRef } from "../claims/remote-payload";
import type { Holder } from "../claims/holder";
import { readOriginClaims } from "../claims/remote-read";
import { pendingBoardChange } from "../close/board";
import { exactPhase } from "../context/select-phase";
import { statusEvidence } from "../context/release-lines";
import { renderStatusTable } from "../context/status-table";
import type { Env } from "../core/env";
import { gitAt, gitCommonDir, type Git } from "../core/git";
import { networkGit } from "../core/remote-git";
import { NETWORK } from "../core/remote-push";
import type { Result } from "../core/result";
import type { Runner } from "../core/run";
import type { CommittedDocs, SpecDocs } from "../core/spec-docs";
import type { SpecState } from "../core/spec-state";
import { claimEvidence } from "../crew/claim-evidence";
import type { CrewDeps } from "../crew/deps";
import { documentsAt } from "../mainline/main-documents";
import { planWriteProblem, type PlanSource } from "../plan/read-plans";
import { publishedSettings } from "../playbook/settings";
import { RECORD_REF } from "../record/layout";
import { recordViewOf } from "../record/read";
import { claudeSessionReader } from "../runtime/claude/sessions";
import { loadLiveSessions } from "../sessions/live";
import { CLAUDE_CODE_SOURCE, ownSession, ownSessionId } from "../sessions/own";
import { psProcStarts } from "../sessions/proc-starts";
import { withBoardLines } from "./context";
import type { NamedStatus } from "./named-status";
import { statusClaims, type JudgeClaims } from "./origin-status-claims";

export interface OriginStatusDeps {
  runner: Runner;
  env: Env;
  holder: Holder;
  read(): Promise<Result<RuntimeBoardInputs>>;
  judge: JudgeClaims;
}

interface Published {
  branch: string;
  head: string;
  docs: CommittedDocs;
}

const retry = { ok: false, reason: "status evidence changed or incomplete, refresh origin before retrying" } as const;

function featureTip(git: Git, branch: string, checkout: string): Result<string> {
  const ref = "refs/heads/" + branch;
  const remote = networkGit(git).out(["ls-remote", "--refs", "origin", ref], NETWORK);
  if (!remote.ok) return retry;
  const [head] = remote.value.split("\t");
  if (!head || !validClaimSha(head) || remote.value !== head + "\t" + ref) return retry;
  if (head !== checkout) {
    const fetched = networkGit(git).out(["--no-replace-objects", "fetch", "-q", "--refmap=", "--no-write-fetch-head", "--no-prune",
      "--no-tags", "--no-recurse-submodules", "--no-auto-maintenance", "origin", head], NETWORK);
    if (!fetched.ok) return retry;
    const type = git.out(["--no-replace-objects", "cat-file", "-t", head]);
    if (!type.ok || type.value !== "commit") return retry;
  }
  return { ok: true, value: head };
}

function published(git: Git, inputs: RuntimeBoardInputs): Result<Published> {
  const { base, plans, worktrees, currentPath } = inputs;
  const trees = worktrees.filter((tree) => tree.path === currentPath);
  const tree = trees[0];
  if (!tree || trees.length !== 1 || tree.prunable || tree.detached || !tree.branch || !validClaimSha(tree.head)
    || base.fetch === "local" || !base.fetch.ok || !validClaimSha(base.sha) || !inputs.remoteDocuments) return retry;
  const main = documentsAt(git, base.sha);
  if (!main.ok) return main;
  const { settings, problems } = publishedSettings(main.value);
  if (problems.length) return { ok: false, reason: "cannot verify published settings. " + problems.join(", ") };
  if (plans.record.kind === "read" && (!settings.board.record || !plans.record.live
    || plans.record.view.tip.kind !== "at" || !validClaimSha(plans.record.view.tip.sha))) return retry;
  if (settings.docs === "main" || tree.branch === base.branch)
    return { ok: true, value: { branch: base.branch, head: base.sha, docs: main.value } };
  const tip = featureTip(git, tree.branch, tree.head);
  if (!tip.ok) return tip;
  const branch = documentsAt(git, tip.value);
  return branch.ok ? { ok: true, value: { branch: tree.branch, head: tip.value, docs: branch.value } } : branch;
}

function publishedPlan(docs: CommittedDocs, plans: PlanSource, { spec, phase }: NamedStatus): Result<SpecState<SpecDocs>> {
  const problem = planWriteProblem(docs, plans, spec);
  if (problem) return { ok: false, reason: problem };
  const [folder, ...others] = docs.named(spec);
  if (!folder || others.length) return { ok: false, reason: folder ? `${others.length + 1} specs are named ${spec}` : `no spec named ${spec}` };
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
  const listed = networkGit(git).out(["ls-remote", "--symref", "origin", "HEAD", ...extra, RECORD_REF, CLAIM_REFS + "/*"], NETWORK);
  const checked = claimOriginKey(git);
  const tree = worktrees.find((tree) => tree.path === currentPath);
  const head = git.out(["rev-parse", "HEAD"]);
  const branch = git.out(["symbolic-ref", "-q", "HEAD"]);
  return listed.ok && isDeepStrictEqual(tips.sort(), listed.value.split("\n").sort())
    && checked.ok && checked.value === origin && head.ok && head.value === tree?.head
    && branch.ok && branch.value === "refs/heads/" + tree.branch;
}

// What origin has of a spec's plan, and who claims its phases. Nothing here stands in for an answer origin didn't give.
export async function originStatus(cwd: string, { spec, phase }: NamedStatus, { runner, env, holder, read, judge }: OriginStatusDeps): Promise<Result<string>> {
  try {
    if (!validHolder(holder)) return retry;
    const git = gitAt(cwd, runner);
    const origin = claimOriginKey(git);
    if (!origin.ok || !origin.value) return retry;
    const observed = await read();
    if (!observed.ok) return observed;
    const inputs = observed.value;
    const { plans } = inputs;
    if (inputs.currentPath !== cwd) return { ok: false, reason: "published status runs in the root of a checkout" };
    if (plans.pending) return { ok: false, reason: "reconcile queued board changes before reading shared status" };
    const source = published(git, inputs);
    if (!source.ok) return source;
    const { branch, head, docs } = source.value;
    const plan = publishedPlan(docs, plans, { spec, phase });
    const claims = await statusClaims(git, spec, inputs, { own: ownSession(env), holder }, origin.value, judge);
    if (!current(git, inputs, source.value, origin.value)) return retry;
    if (!plan.ok) return plan;
    if (!claims.ok) return claims;
    const state = plan.value;
    const pending = pendingBoardChange(git, spec, recordViewOf(plans.record));
    if (!pending.ok) return pending;
    if (pending.value) return { ok: false, reason: "reconcile board change #" + pending.value.n + " (" + pending.value.state + ")" };
    const lines = ["Read only · origin/" + branch + " at " + head.slice(0, 12) + " · local edits excluded.",
      ...claims.value, "", renderStatusTable(state, statusEvidence(plans, spec))];
    const body = withBoardLines(plans, state.spec, lines.join("\n"), { env, readOnly: true });
    return { ok: true, value: '<spec-pack spec="' + spec + '" mode="status">\n' + body + "\n</spec-pack>" };
  } catch { return retry; }
}

export async function readOriginStatus(cwd: string, request: NamedStatus, deps: CrewDeps): Promise<Result<string>> {
  const { runner, asyncRunner, env, claudeHome } = deps;
  const git = gitAt(cwd, runner), common = gitCommonDir(git);
  if (!common.ok) return common;
  const holder = readHolder(git, hostname());
  return originStatus(cwd, request, { runner, env, holder,
    read: () => loadRuntimeBoardInputs(cwd, { local: false, from: "origin", purpose: "published-status" }, {
      runner, asyncRunner, legacySource: CLAUDE_CODE_SOURCE,
      readers: [claudeSessionReader(CLAUDE_CODE_SOURCE, () => loadLiveSessions(claudeHome, psProcStarts(runner), ownSessionId(env)))],
      remote: { holder, legacySource: () => CLAUDE_CODE_SOURCE, read: readOriginClaims(runner) },
    }),
    judge: (claims) => claimEvidence(deps, common.value, claims) });
}
