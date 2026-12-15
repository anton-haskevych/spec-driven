import { managedWorldReader } from "./support/crew/managed-world";
import type { WorkerTrial } from "./support/runtime/codex/worker-reconnect";
import { runWorkerLifecycle } from "./support/runtime/codex/worker-lifecycle";
import { observer } from "./crew-observer-fixture";
import { unwrap } from "./crew-tick-fixture";
import { check } from "./pr-factories";
import type { Tree } from "./tree";
import { lifecycleFixture } from "./worker-lifecycle-fixture";

export async function heldCrew(tree: Tree, gate: string | null, options?: Parameters<typeof lifecycleFixture>[1]) {
  const f = lifecycleFixture(tree, { ...options, sitter: true });
  const { sample, native, controller, input, ports } = f;
  const checkout = sample.checkouts[0]!;
  const { branch, base, path, head } = checkout.assignment;
  controller.originUrl = base.url;
  sample.projectShip = "auto"; // The controller's explicit hold still wins.
  checkout.deployGate = gate;
  const handle = await f.owned();
  native.state.status = "completed";
  native.state.report = "Merged #999"; // Must never supply the outcome.
  const pr = checkout.pr!;
  const { prs } = sample.inputs;
  if (prs === "local" || !prs.ok) throw Error("expected a listed PR");
  const row = prs.value[0]!;
  const doc = sample.inputs.prDocs.get("alpha")![0]!;
  pr.checks = [check()];
  row.labels = ["hold-for-review"];
  pr.labels = [...row.labels];
  function merged(merge: string, tip = merge) {
    row.state = pr.state = "MERGED";
    row.mergeCommit = pr.mergeCommit = merge;
    sample.inputs.base.sha = base.head = tip;
    pr.baseRefOid = tip;
  }
  function squashed(sha: string) {
    merged(sha);
    pr.mergeMethod = "squash";
    pr.review = "approved";
    pr.reviewedHead = head;
    doc.state = "merged";
    doc.method = "squash";
    doc.mergedSha = sha;
  }
  const archived: string[] = [];
  const trial: WorkerTrial = { archive: async request => {
    archived.push(request.id);
    return { ok: true, value: { ...request, outcome: "acknowledged" } };
  } };
  const archive = () => runWorkerLifecycle(input, controller, native.ports, { kind: "reconnect", ports, handle, trial });
  const observe = async () => unwrap(await f.reconnect(handle));
  const { port } = observer(handle, {
    activity: "completed", children: { foreground: "clear", yielded: "clear", descendants: "clear" },
    completion: { handle, text: native.state.report, facts: { kind: "babysit", claimLive: false } },
  });
  const checks = { read: managedWorldReader([], ports.read), observers: [port] };
  return { ...f, checkout, pr, row, doc, branch, base, path, head, merged, squashed, handle, archive, archived, trial, observe, checks };
}
