import { workerReaders } from "./worker-readers";
import { isDeepStrictEqual } from "node:util";
import { claimRef, CLAIM_REFS } from "../../claims/remote-payload";
import { fullCommit } from "../../core/commit";
import { gitAt, type Git } from "../../core/git";
import { parseJson } from "../../core/json";
import { isOffered } from "../../core/people";
import { NETWORK } from "../../core/remote-push";
import { defaultBranch } from "../../core/run";
import { SPEC_NAME } from "../../core/spec-folders";
import { runIdentity } from "../../crew/background-admission";
import { recoverableClaim } from "../../crew/claim-recovery";
import { runFileStore, systemCrewDeps, type CrewDeps, type RunFileStore } from "../../crew/deps";
import { participant } from "../../crew/machine-participants";
import { receiptId, workerTitle, reservationOf } from "../../crew/reservations-document";
import { parseRunFile } from "../../crew/run-state";
import { checkoutProblem, unpublishedPlan } from "../../crew/worker-progress";
import { hasFinishedStatus } from "../../graph/nodes";
import { boardBase } from "../../plan/board-base";
import { DEFAULT_PR_GROUP, deliveryBranch, prBranch, readPrDoc, type PrDoc } from "../../plan/docs/pr-doc";
import { shipsAloneIn } from "../../plan/docs/spec-branch-rules";
import { readSpecDoc } from "../../plan/docs/spec-doc";
import { prDocPath, specDocPath, validateRecordDoc } from "../../plan/kinds";
import { continuePlan, unfinishedGroups } from "../../plan/ops/continue-branch";
import { gitMergeEvidence, mergeProofPlan } from "../../plan/merge-proof";
import { failureOf, PLAN_OPS } from "../../plan/pr-sync-send";
import { readPlansAt } from "../../plan/read-plans";
import type { JoinedPlan } from "../../plan/state-source";
import { ghClient } from "../../pr/gh";
import { fetchPrLists } from "../../pr/gh-lists";
import { staleSpecLease } from "../../publish/lane-rejection";
import { pinDefault } from "../../publish/snapshot";
import { RECORD_REF } from "../../record/layout";
import { gitRecordPort, type RecordPort } from "../../record/ref";
import { writeRecord } from "../../record/write";
import { stampedBy } from "../../sessions/facts";
import { hasUncommittedChanges } from "../../trees/uncommitted";
import { loadWorkspaces } from "../../workspaces/list";
import { changed, controllerProblem, withControl } from "./controller";

export const CONTINUE_USAGE = "crew continue --spec <spec> --controller <current>";
const uncertain = "Publication unconfirmed. Recheck this run with crew continue before launching.";

// The merge removes specBranch. Recover its actual ship-alone choices from
// the transition in record history, including for pre-upgrade runs.
function priorCut(git: Git, spec: string, tip: string, merged: PrDoc) {
  const path = specDocPath(spec);
  const end = git.out(["--no-replace-objects", "log", "-1", "--format=%H", "-S", '"specBranch"', tip, "--", path]);
  if (!end.ok || !fullCommit(end.value)) return;
  const old = git.out(["--no-replace-objects", "show", end.value + "^:" + path]);
  const result = git.out(["--no-replace-objects", "show", end.value + ":" + prDocPath(spec, DEFAULT_PR_GROUP)]);
  const cut = old.ok && readSpecDoc(parseJson(old.value)).doc?.specBranch;
  const doc = result.ok && readPrDoc(parseJson(result.value)).doc;
  if (cut && doc && doc.state === "merged" && doc.number === merged.number && doc.mergedSha === merged.mergedSha
    && deliveryBranch(spec, cut) === merged.branch) return cut;
}

function retainedLanes(store: RunFileStore, text: string, deps: CrewDeps, plan: JoinedPlan, git: Git) {
  const run = parseRunFile(text);
  const current = deps.machine && runIdentity(store, text, deps.machine.host);
  const spec = plan.spec.name;
  if (!current || current.spec !== spec || !isOffered(plan.spec.owner, current.runner)) return;
  const records = participant(current.repository, false);
  if (!records) return;
  const rows = records.workers.filter(row => reservationOf(row).target.spec === spec);
  const claims = records.claims.filter(row => row.claim.spec === spec);
  const remote = git.out(["ls-remote", "--refs", "origin", CLAIM_REFS + "/" + spec + "/*"], NETWORK);
  if (!remote.ok || rows.length !== run.launched.length || rows.length !== claims.length) return;
  const refs = new Set(remote.value.split("\n").filter(Boolean).map(line => line.split("\t")[1]));
  const active = new Map<string, string>();
  for (const row of rows) {
    const r = reservationOf(row);
    const phase = plan.phases.find(p => p.id === r.target.id);
    if (!phase?.pr || phase.retired || !r.checkout || r.target.kind !== "execute" || r.run !== current.run
      || r.generation !== current.generation || r.checkout.branch !== prBranch(spec, phase.pr) || active.has(r.checkout.branch)
      || !run.launched.some(e => e.id === receiptId(row) && e.title === workerTitle(r.target))
      || !refs.delete(claimRef(spec, phase.id))) return;
    const lane = gitAt(r.cwd, deps.runner);
    const head = lane.out(["rev-parse", "HEAD"]);
    if (!head.ok || checkoutProblem(lane, r, false) || !recoverableClaim(lane, row, head.value)) return;
    active.set(r.checkout.branch, r.launchKey);
  }
  if (refs.size || store.read() !== text) return;
  return active;
}

// The new integration ref and the board change are one Git transaction.
// A refused board lease can be rebuilt. A lost reply requires readback.
function continuationPort(port: RecordPort, git: Git, branch: string, base: string, current: () => boolean): RecordPort {
  const ref = "refs/heads/" + branch;
  return { ...port, push(commit, lease) {
    if (lease.kind !== "at" || !current()) return { kind: "failed", reason: changed };
    const refs = [base + ":" + ref, commit + ":" + RECORD_REF];
    const result = git.run(["push", "--porcelain", "--atomic", "--no-verify", "--no-follow-tags", "--recurse-submodules=no",
      "--force-with-lease=" + ref + ":", "--force-with-lease=" + RECORD_REF + ":" + lease.sha, "origin", ...refs],
    { ...NETWORK, env: { ...NETWORK.env, LC_ALL: "C" } });
    if (!result.code) return { kind: "pushed" };
    return staleSpecLease(result, refs, RECORD_REF) ? { kind: "refused" } : { kind: "offline", reason: uncertain };
  } };
}

export async function continueCrew(root: string, args: readonly string[], deps = systemCrewDeps(workerReaders)) {
  const [flag, spec, option, token] = args;
  if (flag !== "--spec" || !spec || !SPEC_NAME.test(spec) || option !== "--controller" || !token || args.length !== 4)
    return "usage: " + CONTINUE_USAGE;
  const store = runFileStore(root, deps.runner, spec);
  if (!store.ok) return store.reason;
  const text = store.value.read();
  if (!text || controllerProblem(text, deps, token) || parseRunFile(text).spec !== spec) return changed;
  if (parseRunFile(text).state !== "running") return "crew continue: preserve the paused or finished run";
  return withControl(store.value, text, changed, () => continueOwned(root, spec, store.value, text, deps));
}

async function continueOwned(root: string, spec: string, store: RunFileStore, text: string, deps: CrewDeps) {
  const git = gitAt(root, deps.runner);
  const branch = defaultBranch(root, deps.runner);
  const port = gitRecordPort(git);
  if (!branch || !port) return "crew continue: cannot verify origin and the default branch";
  const read = () => readPlansAt(root, deps, deps.now());
  const plans = read();
  const recorded = plans.joined(spec);
  const last = plans.prs(spec)?.find(d => d.group === DEFAULT_PR_GROUP);
  if (!recorded || !last || unpublishedPlan(plans, git, root, spec) || plans.record.kind !== "read"
    || plans.record.view.tip.kind !== "at" || recorded.spec.status === "paused" || hasFinishedStatus(recorded.spec) || recorded.spec.stale)
    return "crew continue: verify the current published plan and run";
  const verify = () => {
    const fresh = read();
    const cut = fresh.joined(spec)?.spec.specBranch;
    if (!cut || unpublishedPlan(fresh, git, root, spec)) return uncertain;
    const head = deliveryBranch(spec, cut);
    const tip = pinDefault(git, head, NETWORK);
    if (!tip.ok || !fresh.prs(spec)?.some(d => d.group === DEFAULT_PR_GROUP && d.branch === head && d.state !== "merged")
      || !git.out(["--no-replace-objects", "merge-base", "--is-ancestor", cut.cutFrom, tip.value]).ok) return uncertain;
    return "Spec branch: " + head + " verified from " + cut.cutFrom + ". Keep the same controller and active assignments. Use merge-back for the lanes.";
  };
  if (recorded.spec.specBranch) return verify();
  if (last.state !== "merged" || !last.number || !last.mergedSha || !fullCommit(last.mergedSha))
    return "crew continue: no merged integration PR";
  const cut = priorCut(git, spec, plans.record.view.tip.sha, last);
  if (!cut) return "crew continue: cannot verify the previous integration layout";
  const base = await boardBase(git, branch, "crew continue");
  if (!base.ok) return base.reason;
  const sha = base.value.tip;
  const contained = (id: string) => git.run(["--no-replace-objects", "merge-base", "--is-ancestor", id, sha]).code === 0;
  const pr = ghClient(root, deps.runner).prView(last.number);
  if (!pr.ok || pr.value.state !== "MERGED" || pr.value.number !== last.number || pr.value.mergeCommit !== last.mergedSha
    || pr.value.headRefName !== last.branch || pr.value.baseRefName !== branch || !contained(last.mergedSha)
    || (last.headRefOid && last.headRefOid !== pr.value.headRefOid)) return "crew continue: verify the previous PR on " + branch;
  // The lanes start over below. What this merge shipped has to be on its phases before that.
  const proof = failureOf(await writeRecord(port, mergeProofPlan([{ spec, number: last.number, ...(pr.value.closedAt && { endedAt: pr.value.closedAt }) }], gitMergeEvidence(git, branch, true)), { validate: validateRecordDoc, maxOps: PLAN_OPS }));
  if (proof) return `crew continue: the merge of #${last.number} is not on its phases yet: ${proof}. Run it again`;
  const proven = read();
  const previous = proven.joined(spec);
  const docs = proven.prs(spec);
  if (!previous || !docs || unpublishedPlan(proven, git, root, spec)) return "crew continue: verify the current published plan and run";
  const intent = { spec, shipAlone: cut.shipAlone, isolated: true as const, cutFrom: sha, cutAt: deps.now().toISOString() };
  const head = deliveryBranch(spec, intent);
  const active = retainedLanes(store, text, deps, previous, git);
  if (!active) return "crew continue: reconcile outstanding assignments or claims";
  const lanes = [...unfinishedGroups(previous, docs)].filter(group => !shipsAloneIn(cut, group)).map(group => prBranch(spec, group));
  if (!lanes.length) return "crew continue: no unfinished integration lanes";
  const existing = loadWorkspaces(git);
  const remote = git.out(["ls-remote", "--heads", "origin", head, ...lanes], NETWORK);
  const lists = await fetchPrLists(root, deps.asyncRunner);
  if (!existing.ok || !remote.ok || !lists.ok) return "crew continue: cannot verify branches or open PRs";
  const refs = new Map(remote.value.split("\n").filter(Boolean).map(line => {
    const [tip, ref] = line.split("\t");
    return [ref?.slice(11), tip];
  }));
  if (lists.value.open.some(row => !row || typeof row !== "object" || !("headRefName" in row) || typeof row.headRefName !== "string"
    || [head, last.branch, ...lanes].includes(row.headRefName))) return "crew continue: an existing PR still owns a delivery branch";
  if (refs.has(head) || git.out(["show-ref", "--verify", "--quiet", "refs/heads/" + head]).ok)
    return "crew continue: preserve existing " + head;
  for (const lane of lanes) {
    if (active.has(lane)) continue;
    const tree = existing.value.find(t => t.branch === lane);
    const local = git.out(["rev-parse", "--verify", "refs/heads/" + lane]);
    const tip = refs.get(lane);
    if ((tree && hasUncommittedChanges(tree.path, deps.runner))
      || (local.ok && !contained(local.value)) || (tip && !contained(tip))) return "crew continue: preserve outstanding work on " + lane;
  }
  const current = () => {
    if (!isDeepStrictEqual(active, retainedLanes(store, text, deps, previous, git))) return false;
    const latest = git.out(["ls-remote", "--refs", "origin", "refs/heads/" + branch], NETWORK);
    return latest.ok && latest.value === sha + "\trefs/heads/" + branch;
  };
  const atomic = continuationPort(port, git, head, sha, current);
  const save = stampedBy(git, deps.env, root, deps.now())(continuePlan(intent, previous, docs, pr.value.closedAt));
  const written = await writeRecord(atomic, save, { validate: validateRecordDoc, snapshot: true });
  if (written.kind === "refused" || written.kind === "failed") return "crew continue: " + written.reason;
  if (written.kind === "invalid") return "crew continue: " + written.problems.join(", ");
  return verify();
}
