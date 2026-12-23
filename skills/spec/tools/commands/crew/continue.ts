import { workerHosts } from "./worker-hosts";
import { fullCommit } from "../../core/commit";
import { gitAt, type Git } from "../../core/git";
import { isRecord, stringField } from "../../core/frontmatter";
import { parseJson } from "../../core/json";
import { isOffered } from "../../core/people";
import { NETWORK } from "../../core/remote-push";
import { defaultBranch } from "../../core/run";
import { SPEC_NAME } from "../../core/spec-folders";
import { runFileStore, systemCrewDeps, type CrewDeps, type RunFileStore } from "../../crew/deps";
import { joinRelease } from "../../crew/join-release";
import { keptWorkLines, readKeptWork } from "../../crew/kept-work";
import { parseRunFile } from "../../crew/run-state";
import { unpublishedPlan } from "../../crew/worker-progress";
import { hasFinishedStatus } from "../../graph/nodes";
import { boardBase } from "../../plan/board-base";
import { deliveryBranch, prBranch, readPrDoc, type PrDoc } from "../../plan/docs/pr-doc";
import { DEFAULT_PR_GROUP } from "../../plan/docs/default-pr-group";
import { shipsAloneIn } from "../../plan/docs/spec-branch-rules";
import { readSpecDoc } from "../../plan/docs/spec-doc";
import { prDocPath, specDocPath, validateRecordDoc } from "../../plan/kinds";
import { continuePlan, unfinishedGroups } from "../../plan/ops/continue-branch";
import { gitMergeEvidence, mergeProofPlan } from "../../plan/merge-proof";
import { prObservedOf } from "../../plan/pr-observed";
import { isArchivedPr } from "../../plan/pr-sync";
import { endRelease } from "../../plan/ops/release";
import { failureOf, PLAN_OPS, recordPr } from "../../plan/pr-sync-send";
import { readPlansAt, type PlanSource } from "../../plan/read-plans";
import { writeRelease } from "../../plan/write-release";
import { ghClient, prLookup } from "../../pr/gh";
import { fetchPrLists } from "../../pr/gh-lists";
import { staleSpecLease } from "../../publish/lane-rejection";
import { pinDefault } from "../../publish/snapshot";
import { RECORD_REF } from "../../record/layout";
import { gitRecordPort, type RecordPort } from "../../record/ref";
import { writeRecord } from "../../record/write";
import { stampedBy } from "../../sessions/facts";
import { changed, controllerProblem, withControl } from "../../crew/controller";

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

// The new integration ref and the board change are one Git transaction. Main may have moved since: any main that holds
// the merge is a valid start.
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

export async function continueCrew(root: string, args: readonly string[], deps = systemCrewDeps(workerHosts)) {
  const [flag, spec, option, token] = args;
  if (flag !== "--spec" || !spec || !SPEC_NAME.test(spec) || option !== "--controller" || !token || args.length !== 4)
    return "usage: " + CONTINUE_USAGE;
  const store = runFileStore(root, deps.runner, spec);
  if (!store.ok) return store.reason;
  const text = store.value.read();
  if (!text || controllerProblem(text, deps, token) || parseRunFile(text).spec !== spec) return changed;
  if (parseRunFile(text).state !== "running") return "crew continue: preserve the paused or finished run";
  return withControl(store.value, text, changed, async () => (await continueOwned(root, spec, store.value, text, deps)).text);
}

// `nothing-left`: everything that ships through this branch has shipped, and a release that was under way is over.
export type Continued = { kind: "published" | "nothing-left" | "held"; text: string };
const held = (text: string): Continued => ({ kind: "held", text });

interface Run {
  root: string;
  spec: string;
  store: RunFileStore;
  text: string;
  deps: CrewDeps;
  git: Git;
  branch: string;
  port: RecordPort;
}

const mainPr = (plans: PlanSource, spec: string) => plans.prs(spec)?.find(d => d.group === DEFAULT_PR_GROUP);

// Undefined: the published board can't be trusted for a change right now.
function currentPlan({ root, spec, deps, git }: Run) {
  const plans = readPlansAt(root, deps, deps.now());
  const plan = plans.joined(spec);
  const last = mainPr(plans, spec);
  const docs = plans.prs(spec);
  if (!plan || !last || !docs || unpublishedPlan(plans, git, root, spec) || plans.record.kind !== "read" || plans.record.view.tip.kind !== "at") return;
  return { plan, last, docs, tip: plans.record.view.tip.sha };
}

// For whoever holds the run's control. `text` is the run file as it is now.
export async function continueOwned(root: string, spec: string, store: RunFileStore, text: string, deps: CrewDeps): Promise<Continued> {
  const git = gitAt(root, deps.runner);
  const branch = defaultBranch(root, deps.runner);
  const port = gitRecordPort(git);
  if (!branch || !port) return held("crew continue: cannot verify origin and the default branch");
  const run = { root, spec, store, text, deps, git, branch, port };
  const unseen = await recordUnseenMerge(run);
  if (unseen) return held(unseen);
  const now = currentPlan(run);
  if (!now || now.plan.spec.status === "paused" || hasFinishedStatus(now.plan.spec) || now.plan.spec.stale)
    return held("crew continue: verify the current published plan and run");
  if (!isOffered(now.plan.spec.owner, parseRunFile(text).runner ?? "")) return held("crew continue: " + spec + " belongs to " + now.plan.spec.owner + ". Their crew continues it");
  return now.plan.spec.specBranch ? verified(run) : publishNext(run, now);
}

// Merged on github.com and not on the board yet: the old branch would still look like the current one.
async function recordUnseenMerge(run: Run): Promise<string | undefined> {
  const { root, spec, deps } = run;
  const now = currentPlan(run);
  if (!now?.plan.spec.specBranch || now.last.state === "merged") return;
  const seen = prLookup(ghClient(root, deps.runner), now.last.branch);
  if (seen.kind !== "found" || seen.view.state !== "MERGED" || seen.view.headRefName !== now.last.branch) return;
  await recordPr(root, now.plan, prObservedOf(seen.view), "crew continue", deps);
  if (currentPlan(run)?.plan.spec.specBranch) return "crew continue: PR #" + seen.view.number + " is merged, and the board does not show it yet. Run pr status " + spec + ", then this again";
}

// The published branch, whoever's write put it there: also the answer after a lost reply.
function verified(run: Run): Continued {
  const { spec, git, deps } = run;
  const now = currentPlan(run);
  const cut = now?.plan.spec.specBranch;
  if (!now || !cut) return held(uncertain);
  const head = deliveryBranch(spec, cut);
  const tip = pinDefault(git, head, NETWORK);
  if (!tip.ok || now.last.branch !== head || now.last.state === "merged"
    || !git.out(["--no-replace-objects", "merge-base", "--is-ancestor", cut.cutFrom, tip.value]).ok) return held(uncertain);
  const lanes = [...unfinishedGroups(now.plan, now.docs)].filter(group => !shipsAloneIn(cut, group)).map(group => prBranch(spec, group));
  const shipped = now.docs.filter(isArchivedPr).toSorted((a, b) => (b.number ?? 0) - (a.number ?? 0))[0];
  return { kind: "published", text: ["Spec branch: " + head + " verified from " + cut.cutFrom + ". Keep the same controller and active assignments. Use merge-back for the lanes.",
    ...keptWorkLines({ lanes: readKeptWork(git, deps.runner, lanes, tip.value),
      ...(shipped?.number && { shipped: { number: shipped.number, branch: readKeptWork(git, deps.runner, [shipped.branch], tip.value) } }) })].join("\n") };
}

async function publishNext(run: Run, { last, tip }: NonNullable<ReturnType<typeof currentPlan>>): Promise<Continued> {
  const { root, spec, store, text, deps, git, branch, port } = run;
  if (last.state !== "merged" || !last.number || !last.mergedSha || !fullCommit(last.mergedSha))
    return held("crew continue: no merged integration PR");
  const cut = priorCut(git, spec, tip, last);
  if (!cut) return held("crew continue: cannot verify the previous integration layout");
  const base = await boardBase(git, branch, "crew continue");
  if (!base.ok) return held(base.reason);
  const pr = ghClient(root, deps.runner).prView(last.number);
  if (!pr.ok || pr.value.state !== "MERGED" || pr.value.number !== last.number || pr.value.mergeCommit !== last.mergedSha
    || pr.value.headRefName !== last.branch || pr.value.baseRefName !== branch
    || git.run(["--no-replace-objects", "merge-base", "--is-ancestor", last.mergedSha, base.value.tip]).code !== 0
    || (last.headRefOid && last.headRefOid !== pr.value.headRefOid)) return held("crew continue: verify the previous PR on " + branch);
  // The lanes start over below. What this merge shipped has to be on its phases before that.
  const evidence = gitMergeEvidence(git, branch, true);
  const proof = failureOf(await writeRecord(port, mergeProofPlan([{ spec, number: last.number, ...(pr.value.closedAt && { endedAt: pr.value.closedAt }) }], evidence), { validate: validateRecordDoc, maxOps: PLAN_OPS }));
  if (proof) return held(`crew continue: the merge of #${last.number} is not on its phases yet: ${proof}. Run it again`);
  const proven = currentPlan(run);
  if (!proven) return held("crew continue: verify the current published plan and run");
  const lanes = [...unfinishedGroups(proven.plan, proven.docs)].filter(group => !shipsAloneIn(cut, group)).map(group => prBranch(spec, group));
  if (!lanes.length) {
    const { release } = proven.plan.spec;
    const open = release && await writeRelease(root, deps, endRelease(spec, release.id));
    return open ? held("crew continue: everything has shipped, but the release could not be ended: " + open)
      : { kind: "nothing-left", text: "crew continue: no unfinished integration lanes. Nothing is left to continue" };
  }
  const lists = await fetchPrLists(root, deps.asyncRunner);
  if (!lists.ok) return held("crew continue: cannot verify open PRs");
  const open = lists.value.open.find(row => !row || typeof row !== "object" || !("headRefName" in row) || typeof row.headRefName !== "string"
    || [last.branch, ...lanes].includes(row.headRefName));
  if (open) return held("crew continue: an open PR still uses " + (isRecord(open) ? stringField(open, "headRefName") : "a delivery branch") + ". Merge or close it first");
  const from = joinRelease(git, base.value.tip, { spec, number: last.number, head: pr.value.headRefOid }, evidence);
  if (!from.ok) return held("crew continue: " + from.reason);
  const intent = { spec, shipAlone: cut.shipAlone, isolated: true as const, cutFrom: from.value, cutAt: deps.now().toISOString() };
  const atomic = continuationPort(port, git, deliveryBranch(spec, intent), from.value, () => store.read() === text);
  const save = stampedBy(git, deps.env, root, deps.now())(continuePlan(intent, proven.plan, proven.docs, pr.value.closedAt));
  const written = await writeRecord(atomic, save, { validate: validateRecordDoc, snapshot: true });
  if (written.kind === "refused" || written.kind === "failed") return held("crew continue: " + written.reason);
  if (written.kind === "invalid") return held("crew continue: " + written.problems.join(", "));
  return verified(run);
}
