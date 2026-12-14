import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { createExclusive } from "../../claims/atomic-file";
import type { ManagedBoardDeps } from "../../commands/managed-board";
import type { ExportScope } from "../../commands/managed-export";
import { recoverUnjoin, type UnjoinRecovery } from "../../commands/managed-join";
import { fullCommit } from "../../core/commit";
import { isRecord } from "../../core/frontmatter";
import { recordPortsOf, type GitSeams } from "../../core/git-seams";
import { parseJson } from "../../core/json";
import { unjoinEvidence } from "../../plan/phase-writer";
import type { RecordPort } from "../../record/ref";
import { openRecordView } from "../../record/view";
import type { BoardBinding } from "./board-invocation";
import type { JoinPorts } from "./join-ports";
import { readEntry } from "./managed-entry-intent";
import type { RecordScope } from "./paired-export";

type Approval = { intended: RecordScope; scope: ExportScope; planVersion: number };
const held = { ok: false, reason: "Keep the banner and verify the original unjoin and its exact board history." } as const;

function fileAt(common: string, removed: string) {
  return join(common, "spec-driven-unjoin-" + removed + ".json");
}

function receipt(bound: BoardBinding, approval: Approval, removed: string) {
  const { selectionId, operation, preview, ...writer } = approval.intended;
  const { originKey, floor } = bound.pin;
  const evidence = [writer, originKey, floor, approval.scope, approval.planVersion, removed];
  return JSON.stringify({ tip: approval.scope.tip, removed,
    digest: Bun.CryptoHasher.hash("sha256", JSON.stringify(evidence), "hex") });
}

export function recordRemoval(bound: BoardBinding, approval: Approval, writer: ManagedBoardDeps): ManagedBoardDeps {
  const recordPorts: GitSeams["recordPorts"] = git => {
    const ports = recordPortsOf(git, writer);
    if (!ports) return;
    let sent: string | undefined;
    const push: RecordPort["push"] = (commit, lease) => {
      const failed = { kind: "failed", reason: held.reason } as const;
      if (lease.kind !== "at" || !fullCommit(commit) || !bound.current()) return failed;
      if (!sent) {
        const file = fileAt(bound.common, commit);
        const text = receipt(bound, approval, commit);
        if (lease.sha !== approval.scope.tip || !createExclusive(file, text, crypto.randomUUID()) || readEntry(file) !== text) return failed;
        sent = commit;
      } else if (lease.sha !== sent) return failed;
      return ports.port.push(commit, lease);
    };
    return { ...ports, port: { ...ports.port, push } };
  };
  return { ...writer, seams: { recordPorts } };
}

export function removalSource(bound: BoardBinding, port: RecordPort, live: string) {
  const { common, git } = bound;
  if (!fullCommit(live)) return;
  const direct = readEntry(fileAt(common, live));
  const parent = direct === undefined && git.out(["--no-replace-objects", "show", "-s", "--format=%P", live, "--"]);
  const removed = parent && parent.ok ? parent.value : live;
  if (!fullCommit(removed)) return;
  const text = direct ?? readEntry(fileAt(common, removed));
  const row = parseJson(text ?? "");
  if (!isRecord(row) || typeof row.tip !== "string" || !fullCommit(row.tip) || row.removed !== removed) return;
  const original = openRecordView(port, { kind: "at", sha: row.tip });
  if (!original.ok) return;
  return { view: original.value, tip: row.tip, removed, ...(live !== removed && { ended: live }) };
}

type Source = NonNullable<ReturnType<typeof removalSource>>;

export function recoveryProof(bound: BoardBinding, port: RecordPort, source: Source, approval: Approval) {
  const { removed, ended, view } = source;
  const { scope, planVersion } = approval;
  const request: UnjoinRecovery = { action: "recover-unjoin", originKey: bound.pin.originKey, generation: scope.generation,
    scope, planVersion, removed, ...(ended && { ended }) };
  const text = receipt(bound, approval, removed);
  const current = () => readEntry(fileAt(bound.common, removed)) === text;
  if (!current() || !unjoinEvidence({ git: bound.git, port, own: scope.actor.ref, now: new Date() }, request, view)) return;
  return { request, current };
}

type Recovery = NonNullable<ReturnType<typeof recoveryProof>>;

export async function confirmRecovery(bound: BoardBinding, ports: JoinPorts, recovery: Recovery,
  draft: { intended: RecordScope; guard: ManagedBoardDeps["snapshotGuard"]; runner: ManagedBoardDeps["runner"] }) {
  const { operation, preview, ...expected } = draft.intended;
  const writer = await ports.bindBoardWriter(bound.input, ["spec"], { ...bound.deps, runner: draft.runner });
  if (!writer.ok || !isDeepStrictEqual(writer.scope, expected) || !(await bound.active.refresh()).ok
    || !recovery.current() || !bound.consume()) return held;
  const { request } = recovery;
  const approved = { ...request, projectDir: bound.cwd, own: expected.own };
  const result = await recoverUnjoin(bound.cwd, request, {
    ...writer.bound, snapshotGuard: draft.guard,
    authorize: actual => bound.current() && recovery.current() && isDeepStrictEqual(approved, actual)
      ? { ok: true, value: true } : held,
  });
  if (!result.ok) return result;
  return { ok: true, value: { kind: "unjoined", cleanup: "complete", sha: result.value,
    line: request.scope.spec + " unjoin verified. Commit and publish the local banner removal separately." } } as const;
}
