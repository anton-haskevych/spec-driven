import { lstatSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { fullCommit } from "../../core/commit";
import { gitAt } from "../../core/git";
import type { Result } from "../../core/result";
import type { Runner } from "../../core/run";
import { LOCAL_CODEX } from "../../hooks/codex-scope";
import { inspectCandidate } from "./candidate";
import { codexIdentity, runCodexEntry, type CodexEntryDeps, type CodexEntryRequest } from "./entry";
import { pendingPickup, pickupFile, pinCheckout, serializePilotWrite, type Pickup } from "./pickup-state";
import type { ProbeRpc } from "./probe-rpc";
import { runReviewPanel, type ReviewPanelPorts } from "./review-panel";
import type { ReviewPanel } from "./reviewer-receipts";

import type { ReviewRecord as Draft } from "./review-commit";
type Panel = Awaited<ReturnType<typeof runReviewPanel>>;
type Review = Result<string> & Pick<Panel, "seats" | "batches">;

export interface ReviewBridgePorts extends Omit<ReviewPanelPorts, "reads" | "verifyCouncilAndApply"> {
  verifyCouncil: ReviewPanelPorts["verifyCouncilAndApply"];
  recovery?: { sha: string; endpoint: string };
  verifyFindings?(): Promise<boolean>;
  commit(draft: Draft, base: string): Promise<Result<string>>;
}

const incomplete = { ok: false, reason: "Incomplete review. Keep the reservation and reconcile missing reports." } as const;
const changed = { ok: false, reason: "Review input changed. Preserve the checkout and verify the reserved review." } as const;

function exactAddition(p: Pickup, runner: Runner, draft: Draft, sha: string) {
  if (!fullCommit(sha)) return false;
  const git = gitAt(p.cwd, runner);
  const path = "docs/specs/" + p.spec + "/" + draft.path;
  const blob = git.out(["hash-object", "--stdin"], { stdin: draft.text });
  if (!blob.ok || !fullCommit(blob.value)) return false;
  const added = git.run(["diff", "--no-renames", "--raw", "--no-abbrev", "-z", p.head, sha, "--", path]);
  return !added.code && !added.stderr
    && added.stdout === ":000000 100644 " + "0".repeat(sha.length) + " " + blob.value + " A\0" + path + "\0";
}

function bindReview(input: CodexEntryRequest, deps: CodexEntryDeps, ports: ReviewBridgePorts) {
  const request = structuredClone(input);
  const { cwd, revision } = request;
  const connect = deps.connectReview;
  const owner = codexIdentity(revision, deps);
  if (!owner.ok || !connect || request.request.mode !== "review" || request.command || request.continueAt !== undefined
    || request.reviewedAt !== undefined || request.confirmed || request.fromPrep !== undefined) return;
  const runner: Runner = { run: (argv, opts) => deps.runner.run(argv, {
    ...opts, env: { ...opts?.env, GIT_NO_REPLACE_OBJECTS: "1", GIT_NO_LAZY_FETCH: "1" },
  }) };
  const file = pickupFile(cwd, runner);
  const pickup = pendingPickup(file);
  if (pickup?.mode !== "review" || !pickup.orientation || pickup.root !== deps.assets.root || pickup.successor !== owner.value.id
    || pickup.cwd !== cwd || pickup.spec !== request.request.name || pickup.revision !== revision) return;
  const current = () => {
    const assets = inspectCandidate(pickup.root);
    const identity = codexIdentity(revision, deps);
    return assets.ok && isDeepStrictEqual(assets.value, deps.assets) && identity.ok
      && isDeepStrictEqual(owner.value, identity.value) && isDeepStrictEqual(pickup, pendingPickup(file));
  };
  const recovery = ports.recovery;
  let endpoint = recovery?.endpoint;
  const entry = async (reviewedAt?: string, reviewEvidence?: ReviewPanel) => {
    if (!current()) return changed;
    return runCodexEntry({ ...request, reviewedAt }, { ...deps, runner, reviewEvidence, verifyFindings: ports.verifyFindings, async connectReview(path) {
      endpoint ??= path;
      return endpoint === path ? connect(path) : changed;
    } });
  };
  return { file, cwd, runner, current, owner: owner.value, pickup, entry, connect, endpoint: () => endpoint };
}

type Bound = NonNullable<ReturnType<typeof bindReview>>;

async function gather({ owner, pickup }: Bound, rpc: ProbeRpc, ports: ReviewBridgePorts) {
  let draft: Draft | undefined;
  let evidence: ReviewPanel | undefined;
  let panel: Panel;
  try {
    panel = await runReviewPanel({ pickup, owner, author: { source: LOCAL_CODEX, id: pickup.outgoing } }, {
      projectCouncil: ports.projectCouncil,
      reads: { source: LOCAL_CODEX, request: (method, params) => rpc.request(method, params) },
      capacity: stage => ports.capacity(stage),
      delegate: task => ports.delegate(task),
      async verifyCouncilAndApply(reports) {
        if (reports.seats.some(s => s.status !== "reported")) return incomplete;
        return ports.verifyCouncil(reports);
      },
      async synthesize(reports) {
        if (reports.seats.some(s => s.status !== "reported")) return incomplete;
        const proposal = await ports.synthesize(reports);
        if (!proposal.ok) return proposal;
        draft = structuredClone(proposal.value);
        return { ok: true, value: draft };
      },
    }, verified => { evidence = verified; });
  } finally { rpc.close(); }
  return { draft, evidence, panel };
}

export async function runReviewBridge(input: CodexEntryRequest, deps: CodexEntryDeps, ports: ReviewBridgePorts): Promise<Review> {
  let coverage: Pick<Panel, "seats" | "batches"> = { seats: [], batches: [] };
  const stop = (failure: { ok: false; reason: string }): Review => ({ ...coverage, ...failure });
  try {
    const bound = bindReview(input, deps, ports);
    if (!bound) return stop(changed);
    const { file, cwd, runner, current, pickup, entry, connect } = bound;
    const { recovery } = ports;
    if (!recovery) {
      if (!pinCheckout(pickup, runner).ok) return stop(changed);
      const ready = await entry();
      if (!ready.ok) return stop(ready);
    } else if (!ports.verifyFindings) return stop(changed);
    const endpoint = bound.endpoint();
    if (!endpoint || !current()) return stop(changed);
    const rpc = await connect(endpoint);
    if (!rpc.ok) return stop(rpc);
    const { draft, evidence, panel } = await gather(bound, rpc.value, ports);
    coverage = { seats: panel.seats, batches: panel.batches };
    if (!panel.ok) return stop(panel);
    if (!draft || !evidence || panel.value.some(result => "gap" in result)) return stop(incomplete);
    if (recovery) {
      const finished = await entry(recovery.sha, evidence);
      return finished.ok ? { ...coverage, ok: true, value: recovery.sha } : stop(finished);
    }
    const record = draft;
    const checked = await entry();
    if (!checked.ok) return stop(checked);
    const committed = await serializePilotWrite(file, async () => {
      if (!current() || !pinCheckout(pickup, runner).ok
        || lstatSync(join(cwd, "docs/specs", pickup.spec, record.path), { throwIfNoEntry: false })) return changed;
      const commit = await ports.commit({ ...record }, pickup.head);
      if (!commit.ok) return commit;
      return exactAddition(pickup, runner, record, commit.value) ? commit : changed;
    });
    if (!committed.ok) return stop(committed);
    const finished = await entry(committed.value, evidence);
    return finished.ok ? { ...coverage, ...committed } : stop(finished);
  } catch {
    return stop(changed);
  }
}
