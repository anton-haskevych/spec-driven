import { fullCommit } from "../../core/commit";
import { gitAt, type Git } from "../../core/git";
import { isRecord, stringField } from "../../core/frontmatter";
import { parseJson } from "../../core/json";
import { recordPortsOf } from "../../core/git-seams";
import { NETWORK } from "../../core/remote-push";
import { defaultBranch } from "../../core/run";
import { type CrewDeps } from "../../crew/deps";
import { joinRelease } from "../../crew/join-release";
import { keptWorkLines, readKeptWork } from "../../crew/kept-work";
import { whileRunning, type ReleasingCrew } from "./releasing-crew";
import { afterSender, currentPlan, held, type Continuation, type Held, type Snapshot } from "./continuation-plan";
import { boardBase } from "../../plan/board-base";
import { deliveryBranch, prBranch, readPrDoc, type PrDoc } from "../../plan/docs/pr-doc";
import { DEFAULT_PR_GROUP } from "../../plan/docs/default-pr-group";
import { shipsAloneIn } from "../../plan/docs/spec-branch-rules";
import { readSpecDoc } from "../../plan/docs/spec-doc";
import { prDocPath, specDocPath, validateRecordDoc } from "../../plan/kinds";
import { continuePlan, unchangedDelivery, unfinishedGroups } from "../../plan/ops/continue-branch";
import { gitMergeEvidence, mergeProofPlan } from "../../plan/merge-proof";
import { prObservedOf } from "../../plan/pr-observed";
import { isArchivedPr, staleForDoc, type PrObserved } from "../../plan/pr-sync";
import { endRelease } from "../../plan/ops/release";
import { failureOf, gitAncestry, PLAN_OPS, recordPr } from "../../plan/pr-sync-send";
import { writeRelease } from "../../plan/write-release";
import { ghClient, prLookup } from "../../pr/gh";
import { fetchPrLists } from "../../pr/gh-lists";
import { staleSpecLease } from "../../publish/lane-rejection";
import { pinDefault } from "../../publish/snapshot";
import { RECORD_REF } from "../../record/layout";
import type { RecordPort } from "../../record/ref";
import { writeRecord } from "../../record/write";
import { stampedBy } from "../../sessions/facts";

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
function continuationPort(port: RecordPort, git: Git, branch: string, base: string, crew: ReleasingCrew): RecordPort {
  const ref = "refs/heads/" + branch;
  return { ...port, push(commit, lease) {
    const stopped = crew.stopped();
    if (lease.kind !== "at" || stopped) return { kind: "failed", reason: stopped ?? "board lease unavailable" };
    const refs = [base + ":" + ref, commit + ":" + RECORD_REF];
    const result = git.run(["push", "--porcelain", "--atomic", "--no-verify", "--no-follow-tags", "--recurse-submodules=no",
      "--force-with-lease=" + ref + ":", "--force-with-lease=" + RECORD_REF + ":" + lease.sha, "origin", ...refs],
    { ...NETWORK, env: { ...NETWORK.env, LC_ALL: "C" } });
    if (!result.code) return { kind: "pushed" };
    return staleSpecLease(result, refs, RECORD_REF) ? { kind: "refused" } : { kind: "offline", reason: uncertain };
  } };
}

export type Continued = { kind: "published" | "nothing-left"; text: string } | Held;

interface Run extends Continuation {
  branch: string;
  port: RecordPort;
}

export interface Transition {
  observed: PrObserved;
  previous?: string;
  release?: string;
}

function matches(doc: PrDoc, pr: PrObserved) {
  return doc.state === "merged" && doc.number === pr.number && doc.branch === pr.branch
    && !!pr.mergedSha && doc.mergedSha === pr.mergedSha && !!pr.headRefOid && doc.headRefOid === pr.headRefOid;
}

export async function continueOwned(root: string, spec: string, crew: ReleasingCrew, input: CrewDeps, expected?: Transition): Promise<Continued> {
  const deps = whileRunning(input, crew);
  const git = gitAt(root, deps.runner);
  const branch = defaultBranch(root, deps.runner);
  const ports = recordPortsOf(git, deps);
  if (!branch || !ports?.changes) return held("crew continue: cannot verify origin and the default branch", "read");
  const run: Run = { root, spec, crew, deps, git, branch, port: ports.port, changes: ports.changes, expected: [], exempt: new Set() };
  let now = await afterSender(run);
  if (now.kind === "held") return now;
  const cut = now.plan.spec.specBranch;
  if (!expected && cut) {
    const seen = prLookup(ghClient(root, deps.runner), now.last.branch);
    if (seen.kind === "failed") return held("crew continue: cannot verify the integration PR. " + seen.reason, "read");
    if (seen.kind === "found" && seen.view.state === "MERGED" && seen.view.headRefName === now.last.branch) {
      const observed = prObservedOf(seen.view);
      if (!staleForDoc(now.plan.spec, now.last, observed, gitAncestry(git), branch)) {
        expected = { observed, previous: cut.cutFrom };
        const stopped = crew.stopped();
        if (stopped) return held(stopped, "stop");
        await recordPr(root, now.plan, observed, "crew continue", deps);
        now = currentPlan(run);
        if (now.kind === "held") return now;
      }
    }
  }
  if (expected && now.plan.spec.specBranch?.cutFrom === expected.previous && expected.previous)
    return held(`crew continue: PR #${expected.observed.number} is merged, and the board does not show it yet. Run pr status ${spec}, then this again`, "verify");
  if (now.plan.spec.specBranch) return verified(run, now, expected);
  if (expected && (!matches(now.last, expected.observed) || (now.plan.spec.release && expected.release && now.plan.spec.release.id !== expected.release)))
    return held("crew continue: verify the recorded merge of PR #" + expected.observed.number, "verify");
  return publishNext(run, now, expected);
}

function verified(run: Run, now: Snapshot, expected?: Transition): Continued {
  const { spec, git, deps } = run;
  const cut = now.plan.spec.specBranch;
  if (!cut) return held(uncertain, "verify");
  const head = deliveryBranch(spec, cut);
  const tip = pinDefault(git, head, NETWORK);
  const contains = (sha: string, at: string) => git.out(["--no-replace-objects", "merge-base", "--is-ancestor", sha, at]).ok;
  if (!tip.ok || now.last.branch !== head || now.last.state === "merged" || !contains(cut.cutFrom, tip.value)) return held(uncertain, "verify");
  if (expected) {
    const { observed, previous } = expected;
    if (now.plan.spec.release || !cut.isolated || previous === cut.cutFrom || observed.branch === head
      || !now.docs.some(doc => isArchivedPr(doc) && matches(doc, observed))
      || !observed.mergedSha || !observed.headRefOid || !contains(observed.mergedSha, cut.cutFrom)
      || !contains(observed.headRefOid, cut.cutFrom)) return held(uncertain, "verify");
  }
  const lanes = [...unfinishedGroups(now.plan, now.docs).groups].filter(group => !shipsAloneIn(cut, group)).map(group => prBranch(spec, group));
  const shipped = now.docs.filter(isArchivedPr).toSorted((a, b) => (b.number ?? 0) - (a.number ?? 0))[0];
  return { kind: "published", text: ["Spec branch: " + head + " verified from " + cut.cutFrom + ". Workers keep their assignments and use merge-back for the lanes.",
    ...keptWorkLines({ lanes: readKeptWork(git, deps.runner, lanes, tip.value),
      ...(shipped?.number && { shipped: { number: shipped.number, branch: readKeptWork(git, deps.runner, [shipped.branch], tip.value) } }) })].join("\n") };
}

async function publishNext(run: Run, before: Snapshot, expected?: Transition): Promise<Continued> {
  const { last, tip } = before;
  const { root, spec, crew, deps, git, branch, port } = run;
  if (last.state !== "merged" || !last.number || !last.mergedSha || !fullCommit(last.mergedSha))
    return held("crew continue: no merged integration PR");
  const cut = priorCut(git, spec, tip, last);
  if (!cut || (expected?.previous && cut.cutFrom !== expected.previous)) return held("crew continue: cannot verify the previous integration layout");
  const base = boardBase(git, branch, "crew continue");
  if (!base.ok) return held(base.reason);
  const pr = ghClient(root, deps.runner).prView(last.number);
  if (!pr.ok || pr.value.state !== "MERGED" || pr.value.number !== last.number || pr.value.mergeCommit !== last.mergedSha
    || pr.value.headRefName !== last.branch || pr.value.baseRefName !== branch
    || git.run(["--no-replace-objects", "merge-base", "--is-ancestor", last.mergedSha, base.value.tip]).code !== 0
    || (last.headRefOid && last.headRefOid !== pr.value.headRefOid)) return held("crew continue: verify the previous PR on " + branch);
  const transition = { observed: prObservedOf(pr.value), previous: cut.cutFrom };
  // The lanes start over below. What this merge shipped has to be on its phases before that.
  const evidence = gitMergeEvidence(git, branch, true);
  const prove = mergeProofPlan([{ spec, number: last.number, ...(pr.value.closedAt && { endedAt: pr.value.closedAt }) }], evidence);
  const proof = failureOf(await writeRecord(port, view => unchangedDelivery(view, before.plan, before.docs)
    ? prove(view) : { refused: "The spec changed. Check current work before continuing." }, { validate: validateRecordDoc, maxOps: PLAN_OPS }));
  if (proof) return held(`crew continue: the merge of #${last.number} is not on its phases yet: ${proof}. Run it again`);
  const proven = currentPlan(run);
  if (proven.kind === "held") return proven;
  if (!matches(proven.last, transition.observed) || proven.plan.spec.release?.id !== before.plan.spec.release?.id) return held(uncertain, "verify");
  const { groups, unknown } = unfinishedGroups(proven.plan, proven.docs, evidence);
  const unread = [...unknown].find(group => !shipsAloneIn(cut, group));
  if (unread) return held("crew continue: cannot verify the merged commits for lane " + unread, "verify");
  const lanes = [...groups].filter(group => !shipsAloneIn(cut, group)).map(group => prBranch(spec, group));
  if (!lanes.length) return settle(run, proven, transition.observed);
  const lists = await fetchPrLists(root, deps.asyncRunner);
  if (!lists.ok) return held("crew continue: cannot verify open PRs");
  const open = lists.value.open.find(row => !row || typeof row !== "object" || !("headRefName" in row) || typeof row.headRefName !== "string"
    || [last.branch, ...lanes].includes(row.headRefName));
  if (open) return held("crew continue: an open PR still uses " + (isRecord(open) ? stringField(open, "headRefName") : "a delivery branch") + ". Merge or close it first");
  const from = joinRelease(git, base.value.tip, { spec, number: last.number, head: pr.value.headRefOid }, evidence);
  if (!from.ok) return held("crew continue: " + from.reason);
  const intent = { spec, shipAlone: cut.shipAlone, isolated: true as const, cutFrom: from.value, cutAt: deps.now().toISOString() };
  const atomic = continuationPort(port, git, deliveryBranch(spec, intent), from.value, crew);
  const save = stampedBy(git, deps.env, root, deps.now())(continuePlan(intent, proven.plan, proven.docs, pr.value.closedAt, evidence));
  const written = await writeRecord(atomic, save, { validate: validateRecordDoc, snapshot: true });
  if (written.kind === "refused" || written.kind === "failed") return held("crew continue: " + written.reason);
  if (written.kind === "invalid") return held("crew continue: " + written.problems.join(", "));
  const after = currentPlan(run);
  if (after.kind === "held") return { ...after, text: uncertain + " " + after.text };
  return verified(run, after, transition);
}

async function settle(run: Run, now: Snapshot, observed: PrObserved): Promise<Continued> {
  const { spec, root, deps } = run;
  const { release } = now.plan.spec;
  if (release) {
    const problem = await writeRelease(root, deps, view => unchangedDelivery(view, now.plan, now.docs)
      ? endRelease(spec, release.id)(view) : { refused: "The spec changed before settlement" });
    const after = currentPlan(run);
    if (after.kind === "held") return after;
    if (after.plan.spec.release || after.plan.spec.specBranch || !matches(after.last, observed)
      || [...unfinishedGroups(after.plan, after.docs, gitMergeEvidence(run.git, run.branch)).groups].some(group => !shipsAloneIn(release.sealed, group)))
      return held("crew continue: release settlement unconfirmed. " + (problem ?? "Check the published plan"), "verify");
  }
  return { kind: "nothing-left", text: "crew continue: no unfinished integration lanes. Nothing is left to continue" };
}
