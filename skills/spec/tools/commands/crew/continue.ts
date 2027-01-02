import { fullCommit } from "../../core/commit";
import { gitAt, type Git } from "../../core/git";
import { isRecord, stringField } from "../../core/frontmatter";
import { priorCut } from "../../plan/previous-delivery";
import { recordPortsOf } from "../../sync/write-ports";
import { contains } from "../../core/contains-commit";
import { joinHistories } from "../../core/merge-commits";
import { defaultBranch } from "../../sync/default-branch";
import { type CrewDeps } from "../../crew/deps";
import { listedTips } from "../../crew/listed-branches";
import { keptWorkLines, readKeptWork } from "../../crew/kept-work";
import { whileRunning, type ReleasingCrew } from "./releasing-crew";
import { afterSender, currentPlan, held, type Continuation, type Held, type Snapshot } from "./continuation-plan";
import { boardBase } from "../../plan/board-base";
import { deliveryBranch, prBranch, type PrDoc } from "../../plan/docs/pr-doc";
import { shipsAloneIn } from "../../plan/docs/spec-branch-rules";
import { validateRecordDoc } from "../../plan/kinds";
import { continuePlan, unchangedDelivery, unfinishedGroups } from "../../plan/ops/continue-branch";
import { gitAncestry, gitMergeEvidence, hasShipped } from "../../plan/merge-evidence";
import { mergeProofPlan } from "../../plan/merge-proof";
import { prObservedOf } from "../../plan/pr-observed";
import { isArchivedPr, staleForDoc, type PrObserved } from "../../plan/pr-sync";
import { endRelease } from "../../plan/ops/release";
import { failureOf, PLAN_OPS, recordPr } from "../../plan/pr-sync-send";
import { writeRelease } from "../../plan/write-release";
import { ghClient, prLookup } from "../../pr/gh";
import { fetchPrLists } from "../../pr/gh-lists";
import { pushTogether } from "../../publish/atomic-push";
import { pinDefault } from "../../publish/snapshot";
import { RECORD_REF } from "../../record/layout";
import type { RecordPort } from "../../record/ref";
import { forSomebodyWaiting, writeRecord } from "../../record/write";
import { stampedBy } from "../../sessions/facts";

const uncertain = "Publication unconfirmed. Recheck this run with crew continue before launching.";

// The new integration ref and the board change are one Git transaction. Main may have moved since: any main that holds
// the merge is a valid start.
// A refused board lease can be rebuilt. A lost reply requires readback.
function continuationPort(port: RecordPort, git: Git, branch: string, base: string, crew: ReleasingCrew): RecordPort {
  const ref = "refs/heads/" + branch;
  return { ...port, push(commit, lease) {
    const stopped = crew.stopped();
    if (lease.kind !== "at" || stopped) return { kind: "failed", reason: stopped ?? "board lease unavailable" };
    return pushTogether(git, [{ ref, sha: base, expected: "" }, { ref: RECORD_REF, sha: commit, expected: lease.sha }],
      RECORD_REF, { hooks: false, uncertain });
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
  const tip = pinDefault(git, head);
  if (!tip.ok || now.last.branch !== head || now.last.state === "merged" || contains(git, tip.value, cut.cutFrom) !== true) return held(uncertain, "verify");
  if (expected) {
    const { observed, previous } = expected;
    if (now.plan.spec.release || !cut.isolated || previous === cut.cutFrom || observed.branch === head
      || !now.docs.some(doc => isArchivedPr(doc) && matches(doc, observed))
      || !observed.mergedSha || !observed.headRefOid || contains(git, cut.cutFrom, observed.mergedSha) !== true
      || contains(git, cut.cutFrom, observed.headRefOid) !== true) return held(uncertain, "verify");
  }
  const lanes = [...unfinishedGroups(now.plan, now.docs).groups].filter(group => !shipsAloneIn(cut, group)).map(group => prBranch(spec, group));
  const shipped = now.docs.filter(isArchivedPr).toSorted((a, b) => (b.number ?? 0) - (a.number ?? 0))[0];
  const kept = (branches: readonly string[]) => readKeptWork(git, deps.runner, branches, tip.value, listedTips(git));
  return { kind: "published", text: ["Spec branch: " + head + " verified from " + cut.cutFrom + ". Workers keep their assignments and use merge-back for the lanes.",
    ...keptWorkLines({ lanes: kept(lanes),
      ...(shipped?.number && { shipped: { number: shipped.number, branch: kept([shipped.branch]) } }) })].join("\n") };
}

async function publishNext(run: Run, before: Snapshot, expected?: Transition): Promise<Continued> {
  const { last, tip } = before;
  const { root, spec, crew, deps, git, branch, port } = run;
  if (last.state !== "merged" || !last.number || !last.mergedSha || !fullCommit(last.mergedSha))
    return held("crew continue: no merged integration PR");
  const cut = priorCut(git, spec, tip, last);
  if (!cut || cut === "independent" || (expected?.previous && cut.cutFrom !== expected.previous)) return held("crew continue: cannot verify the previous integration layout");
  const base = boardBase(git, branch, "crew continue");
  if (!base.ok) return held(base.reason);
  const pr = ghClient(root, deps.runner).prView(last.number);
  if (!pr.ok || pr.value.state !== "MERGED" || pr.value.number !== last.number || pr.value.mergeCommit !== last.mergedSha
    || pr.value.headRefName !== last.branch || pr.value.baseRefName !== branch
    || contains(git, base.value.tip, last.mergedSha) !== true
    || (last.headRefOid && last.headRefOid !== pr.value.headRefOid)) return held("crew continue: verify the previous PR on " + branch);
  const transition = { observed: prObservedOf(pr.value), previous: cut.cutFrom };
  // The lanes start over below. What this merge shipped has to be on its phases before that.
  const evidence = gitMergeEvidence(git, branch, true);
  const prove = mergeProofPlan([{ spec, number: last.number }], evidence);
  const proof = failureOf(await writeRecord(port, forSomebodyWaiting(view => unchangedDelivery(view, before.plan, before.docs)
    ? prove(view) : { refused: "The spec changed. Check current work before continuing." }), { validate: validateRecordDoc, maxOps: PLAN_OPS }));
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
  const head = pr.value.headRefOid;
  if (!hasShipped(git, { number: last.number, head })) return held(`crew continue: cannot fetch what PR #${last.number} shipped (${head.slice(0, 7)}). Run it again`);
  const from = joinHistories(git, base.value.tip, head, `Continue ${spec} after PR #${last.number}`);
  if (!from.ok) return held("crew continue: " + from.reason);
  const intent = { spec, shipAlone: cut.shipAlone, isolated: true as const, cutFrom: from.value, cutAt: deps.now().toISOString() };
  const atomic = continuationPort(port, git, deliveryBranch(spec, intent), from.value, crew);
  const save = stampedBy(git, deps.env, root, deps.now())(forSomebodyWaiting(continuePlan(intent, proven.plan, proven.docs, pr.value.closedAt, evidence)));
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
