import { isDeepStrictEqual } from "node:util";
import { rowKey } from "../../../board/phase-keys";
import { prClaimId } from "../../../claims/pr-claim";
import type { RemoteClaimDocument } from "../../../claims/remote-documents";
import { CLAIM_REFS, claimRef } from "../../../claims/remote-payload";
import { fullCommit } from "../../../core/commit";
import { gitAt } from "../../../core/git";
import { isOffered } from "../../../core/people";
import { samePhase } from "../../../core/phase-title";
import type { Runner } from "../../../core/run";
import { openForMerge, reviewedGreen } from "../../../launch/interactive-merge";
import { completedGroup } from "../../../launch/interactive-pr";
import { prBranch } from "../../../plan/docs/pr-doc";
import { HOLD_LABEL } from "../../../pr/actions/hold";
import { prState, summarizeChecks } from "../../../pr/checks/checks";
import { specLayout } from "../../../pr/groups";
import { sameSession, sameSource } from "../../../runtime/identity";
import { ownerOf } from "../../../workspaces/owner";
import type { CloseOut } from "../../../crew/close-out";
import { reviewHold } from "./pr-progress";
import { reviewBlocked } from "./managed-world-offers";
import { managedWorldCovered, verifiedSpec, type ManagedWorldSample } from "./managed-world";
import type { WorkerHandle, WorkerReservation } from "../../../crew/worker-ownership";

export type CheckHeldPr = (handle: WorkerHandle) => CloseOut | undefined;

function verifiedSquash(read: (args: string[]) => string | undefined, head: string, base: string | undefined, merge: string) {
  if (!base || !fullCommit(base) || base === head || base === merge) return false;
  const tree = read(["--no-replace-objects", "rev-parse", "--verify", head + "^{tree}"]);
  return !!tree && fullCommit(tree)
    && read(["--no-replace-objects", "merge-base", "--all", head, merge]) === base
    && read(["--no-replace-objects", "show", "-s", "--format=%P%n%T", merge, "--"]) === base + "\n" + tree;
}

// Read only the controlled checkout and its local origin. Neither a cached
// tracking ref nor the worker's final message proves publication.
function published(runner: Runner, reservation: WorkerReservation, branch: string, tip: string,
  remote: readonly RemoteClaimDocument[], merge?: { sha: string; method: "merge" | "squash" }) {
  const { cwd, repository, heldPr: pin } = reservation;
  if (!pin || !fullCommit(tip)) return false;
  const git = gitAt(cwd, runner);
  const options = { timeoutMs: 1500, env: { GIT_ALLOW_PROTOCOL: "file" } };
  const read = (args: string[]) => {
    const result = git.run(args, options);
    if (result.code === 0 && !result.stderr) return result.stdout.trimEnd();
  };
  const ref = "refs/heads/" + branch;
  const base = "refs/heads/" + pin.base;
  if (read(["rev-parse", "--path-format=absolute", "--git-common-dir"]) !== repository
    || read(["rev-parse", "--show-toplevel"]) !== cwd
    || read(["remote", "get-url", "--all", "origin"]) !== pin.origin
    || read(["symbolic-ref", "-q", "HEAD"]) !== ref
    || read(["rev-parse", "HEAD"]) !== pin.head
    || read(["--no-optional-locks", "status", "--porcelain", "-z", "--untracked-files=normal"]) !== "") return false;
  if (merge) {
    const { sha, method } = merge;
    if (read(["--no-replace-objects", "merge-base", "--is-ancestor", sha, tip]) !== "") return false;
    if (method === "squash") {
      if (sha !== tip || !verifiedSquash(read, pin.head, pin.baseHead, sha)) return false;
    } else if (read(["--no-replace-objects", "merge-base", "--is-ancestor", pin.head, sha]) !== "") return false;
    else if (pin.auto && read(["--no-replace-objects", "show", "-s", "--format=%P", sha, "--"]) !== pin.baseHead + " " + pin.head) return false;
  }
  const refs = git.run(["ls-remote", "--symref", "origin", "HEAD", base, ref, CLAIM_REFS + "/*"], options);
  if (refs.code !== 0 || refs.stderr) return false;
  const actual = refs.stdout.trimEnd().split("\n").sort();
  const expected = ["ref: " + base + "\tHEAD", tip + "\tHEAD", tip + "\t" + base];
  for (const { sha, document: { claim } } of remote) expected.push(sha + "\t" + claimRef(claim.spec, claim.phase));
  // An independent merge may delete the source branch, never repoint it.
  if (!merge || actual.some(line => line.endsWith("\t" + ref))) expected.push(pin.head + "\t" + ref);
  return isDeepStrictEqual(actual, expected.sort());
}

function assignedPhases({ inputs, current }: ManagedWorldSample, tree: ManagedWorldSample["checkouts"][number],
  { spec, id }: WorkerReservation["target"]) {
  const { record } = inputs.plans;
  const state = inputs.states.get(spec);
  if (!state || record.kind !== "read" || !record.live || record.view.tip.kind !== "at" || !fullCommit(record.view.tip.sha)) return;
  const published = specLayout(state, inputs.nodes.get(spec)?.specBranch);
  const verified = verifiedSpec(record.view, inputs, spec, published);
  if (!verified || !isOffered(verified.plan.spec.owner, current.runner)) return;
  const { branch, path } = tree.assignment;
  const ids = completedGroup({ spec, group: id }, { published, checkout: tree.checkout }, branch);
  if (!ids || !published.groups.get(id)?.phases.every(p => p.done)) return;
  for (const phase of ids) {
    const activity = inputs.joinedActivity.get(rowKey({ spec, phase }));
    if (!activity && tree.pr?.state === "MERGED") continue;
    if (activity?.built?.prGroup !== id || activity.wipIn.length || !isDeepStrictEqual(activity.tickedIn, [path])) return;
  }
  return [...ids];
}

function assignment(sample: ManagedWorldSample, { reservation, session }: WorkerHandle) {
  const { heldPr: pin, cwd, target, repository } = reservation;
  const { spec, id } = target;
  const { inputs, checkouts, held, current } = sample;
  const { prs, base, remoteDocuments, snapshot, worktrees, worktreePaths } = inputs;
  if (!pin || target.kind !== "babysit" || current.repository !== repository || current.spec !== spec
    || sample.coverage !== "complete" || !managedWorldCovered(sample) || !remoteDocuments
    || !snapshot.coverage.some(c => c.state === "complete" && sameSource(c.source, session.source))
    || prs === "local" || !prs.ok || base.branch !== pin.base) return;
  const branch = prBranch(spec, id);
  const trees = checkouts.filter(t => t.assignment.path === cwd || t.assignment.branch === branch);
  const [tree] = trees;
  const work = worktrees.filter(w => w.path === cwd || w.branch === branch);
  const [local] = work;
  if (trees.length !== 1 || tree?.clean !== true || work.length !== 1 || local?.path !== cwd || local.branch !== branch
    || local.head !== pin.head || local.isMain || local.detached || local.locked || local.prunable || !worktreePaths.includes(cwd)
    || !isDeepStrictEqual(tree.assignment, { path: cwd, branch, head: pin.head,
      base: { url: pin.origin, branch: pin.base, head: base.sha } })
    || snapshot.sessions.some(s => sameSession(s.ref, session)
      ? s.cwd !== cwd || s.parent || s.continuation || s.attention || s.status !== "idle"
      : ownerOf(s.cwd, worktreePaths) === cwd)) return;
  const phases = assignedPhases(sample, tree, target);
  if (!phases) return;
  const claim = prClaimId(id);
  const matches = (phase: string) => phase.toLowerCase() === claim.toLowerCase()
    || phases.some(id => samePhase(id, phase));
  const docs = [...inputs.documents, ...remoteDocuments.map(row => row.document)];
  if (inputs.claimedWorktreePaths.has(cwd)
    || held.some(t => t.spec === spec && matches(t.kind === "babysit" ? prClaimId(t.id) : t.id))
    || docs.some(({ claim: c }) => c.workspace === cwd || c.branch === branch
      || (c.spec === spec && matches(c.phase)))) return { kind: "waiting", claim } as const;
  return { kind: "assigned", pin, spec, id, branch, tree, prs, base, remoteDocuments } as const;
}

type Assigned = Extract<NonNullable<ReturnType<typeof assignment>>, { kind: "assigned" }>;

function readyForMerge({ pin, tree, branch, base, remoteDocuments }: Assigned, runner: Runner, reservation: WorkerReservation) {
  const { pr } = tree;
  if (!pin.auto || !pr || !pr.external || !pin.baseHead || tree.auto !== pin.auto || tree.deployGate !== pin.deployGate) return false;
  const target = { commit: pin.head, branch, prNumber: pin.number };
  const expected = { target, base: { ...tree.assignment.base, head: pin.baseHead }, external: pr.external };
  return base.sha === pin.baseHead && openForMerge(expected, pr)
    && published(runner, reservation, branch, pin.baseHead, remoteDocuments);
}

function observedPr(found: Assigned, inputs: ManagedWorldSample["inputs"]) {
  const { pin, spec, id, branch, tree, prs } = found;
  const records = inputs.prDocs.get(spec)?.filter(d => d.group === id || d.branch === branch || d.number === pin.number);
  const doc = records?.[0];
  const rows = prs.value.filter(p => p.number === pin.number || (p.branch === branch && p.state === "OPEN"));
  const [row] = rows;
  const { pr } = tree;
  if (records?.length !== 1 || !doc || doc.group !== id || doc.number !== pin.number || doc.branch !== branch
    || doc.headRefOid !== pin.head || !["open", "green", "merged"].includes(doc.state)
    || rows.length !== 1 || !row || row.number !== pin.number || row.branch !== branch || row.headRefOid !== pin.head
    || row.draft !== false || !pr || pr.state !== row.state || pr.origin !== pin.origin || pr.number !== pin.number
    || pr.headRefName !== branch || pr.headRefOid !== pin.head || pr.baseRefName !== pin.base
    || pr.crossRepository !== false || pr.isDraft !== false || pr.deployment !== "clear") return;

  return { pr, row, doc };
}

export function authorizedPrMerge(sample: ManagedWorldSample, handle: WorkerHandle, runner: Runner) {
  const found = assignment(sample, handle);
  if (found?.kind !== "assigned" || reviewHold(sample, handle)) return false;
  const live = observedPr(found, sample.inputs);
  if (!live || live.doc.state === "merged") return false;
  const { row, pr } = live;
  return row.state === "OPEN" && row.url === pr.url && row.review === "approved"
    && row.checks?.verdict.kind === "green" && isDeepStrictEqual(row.labels ?? [], pr.labels)
    && readyForMerge(found, runner, handle.reservation);
}

function inspect(sample: ManagedWorldSample, handle: WorkerHandle, runner: Runner): CloseOut | undefined {
  const found = assignment(sample, handle);
  if (!found || found.kind === "waiting") return found;
  const live = observedPr(found, sample.inputs);
  if (!live) return;
  const { pr, row, doc } = live;
  const { pin, branch, tree, base, remoteDocuments } = found;
  const { current } = sample;
  const { reservation } = handle;
  // A review hold can end the babysitter's work, never authorize a merge.
  if (pr.state === "OPEN") {
    if (pin.auto) return;
    if (current.capacityScope && (pr.checksHead !== pin.head || pin.baseHead !== base.sha || pin.deployGate === undefined
      || tree.deployGate !== pin.deployGate || !row.labels || !row.checks || reviewBlocked(pr)
      || (pr.review !== "approved" && pr.review !== "none"))) return;
    if (doc.state === "merged" || pr.mergeMethod !== undefined || pr.mergeCommit || row.mergeCommit || pr.baseRefOid !== base.sha
      || !pr.labels.some(label => label.toLowerCase() === HOLD_LABEL)
      || (row.labels && !row.labels.some(label => label.toLowerCase() === HOLD_LABEL))
      || (row.review ?? "none") !== pr.review || pr.review === "changes-requested" || pr.mergeable !== "MERGEABLE"
      || (row.checks && row.checks.verdict.kind !== "green")
      || (pr.review === "approved" && pr.reviewedHead !== pin.head)
      || prState(pr, summarizeChecks(pr.checks, pr.external ?? [])) !== "green"
      || !published(runner, reservation, branch, base.sha, remoteDocuments)) return;
    return { kind: "ok", report: `PR #${pin.number} held for review at ${pin.head}` };
  }

  if (pin.auto && (reviewHold(sample, handle) || !pin.baseHead || !pr.external || tree.auto !== pin.auto || pr.mergeMethod !== pin.auto
    || pr.mergeCommit !== base.sha || pr.baseRefOid !== base.sha || doc.state !== "merged" || doc.mergedSha !== base.sha
    || !reviewedGreen({ target: { commit: pin.head, branch, prNumber: pin.number },
      base: { ...tree.assignment.base, head: pin.baseHead }, external: pr.external }, pr))) return;
  const { mergeCommit: merge, mergeMethod: method = "merge" } = pr;
  if (pr.state !== "MERGED" || !merge || !fullCommit(merge) || merge === pin.head || row.mergeCommit !== merge
    || (method !== "merge" && method !== "squash") || (doc.method !== undefined && doc.method !== method)
    || (doc.mergedSha !== undefined && doc.mergedSha !== merge) || (tree.deployment && !pin.deployGate)
    || pin.deployGate === undefined || tree.deployGate !== pin.deployGate) return;
  if (method === "squash" && (pr.review !== "approved" || pr.reviewedHead !== pin.head || pr.baseRefOid !== base.sha
    || (row.review !== undefined && row.review !== pr.review) || (doc.state === "merged" && !doc.mergedSha))) return;
  if (!published(runner, reservation, branch, base.sha, remoteDocuments, { sha: merge, method })) return;
  if (pin.deployGate !== null) {
    const deploy = tree.deployment;
    if (!deploy || deploy.gate !== pin.deployGate || deploy.mergeCommit !== merge || deploy.status === "pending")
      return { kind: "waiting", deployment: pin.deployGate };
    if (deploy.status !== "live") return;
  }
  return { kind: "ok", report: `PR #${pin.number} independently merged at ${merge}` };
}

export function heldPrCheck(sample: ManagedWorldSample, runner: Runner): CheckHeldPr {
  return handle => {
    try { return inspect(sample, handle, runner); } catch { return; }
  };
}
