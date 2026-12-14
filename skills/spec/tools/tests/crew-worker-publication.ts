import { expect } from "bun:test";
import { basename, join } from "node:path";
import { readClaimDocuments } from "../claims/read-documents";
import { readOriginClaims, readRemoteClaimDocuments } from "../claims/remote-read";
import { managedOwnership, previewOwnership, type OwnershipDeps } from "../commands/managed-ownership";
import { gitAt, stateDirIn } from "../core/git";
import type { Runner } from "../core/run";
import type { WorkerHandle } from "../crew/worker-ownership";
import { phaseDocPath } from "../plan/kinds";
import { noteEdit } from "../plan/ops/phase-state";
import { closeTask } from "../plan/ops/tick";
import { readWritablePlan } from "../plan/state-source";
import { serializeDoc } from "../record/document";
import { gitRecordPort } from "../record/ref";
import { readRecordSnapshot } from "../record/view";
import { managedEnd } from "../runtime/codex/managed-end";
import { CLAUDE_CODE_SOURCE } from "../sessions/session-doc";
import { stampSession } from "../sessions/stamp";
import { loadProtectedWorkspaces } from "../workspaces/list";
import { observations } from "./claims-managed-fixture";
import { unwrap } from "./crew-tick-fixture";
import type { WorkingCopy } from "./git-repo";
import { routeGh, stubRunner } from "./stub-runner";

async function prepareWorker(worker: WorkingCopy, handle: WorkerHandle, isolated: Runner) {
  const { session: own, reservation: { cwd, repository, user, machine, target: { spec, id: phase } } } = handle;
  const branch = worker.git("branch", "--show-current");
  const gh = stubRunner([[["gh", "pr", "view", branch], { code: 1, stderr: "no pull requests found" }]]);
  const runner = routeGh(gh, isolated);
  const git = gitAt(cwd, runner);
  const deps: OwnershipDeps = {
    own, holder: { user, host: machine }, runner, now: () => new Date().toISOString(), verifyWriter: verify => verify(),
    async read() {
      const inputs = observations(cwd, own);
      inputs.snapshot.coverage = [own.source, CLAUDE_CODE_SOURCE].map(source => ({ source, state: "complete" }));
      inputs.worktrees = unwrap(loadProtectedWorkspaces(git));
      inputs.documents = unwrap(readClaimDocuments(stateDirIn(repository, "claims"), CLAUDE_CODE_SOURCE));
      inputs.remoteDocuments = unwrap(await readRemoteClaimDocuments(cwd, {
        read: readOriginClaims(runner), legacySource: () => CLAUDE_CODE_SOURCE,
      }));
      return { ok: true, value: inputs };
    },
  };
  const initial = worker.git("rev-parse", "HEAD"), main = worker.git("rev-parse", "origin/main");
  worker.git("push", "-q", "origin", branch);
  expect(unwrap(await managedOwnership(cwd, { action: "take", spec, phase }, deps))).toBe("taken");
  worker.write("src/work.ts", "export const finished = true;\n");
  worker.commitAll("[handoff] " + spec + ": completed phase " + phase);
  const head = worker.git("rev-parse", "HEAD");
  const port = gitRecordPort(git)!;
  const tip = port.fetchTip();
  if (tip.kind !== "at") throw Error("missing controller registration");
  const view = unwrap(readRecordSnapshot(port, tip.sha));
  const row = readWritablePlan(view, spec)?.phases.find(p => p.id === phase);
  if (!row) throw Error("missing assigned phase");
  const actor = { ref: own, host: machine };
  const now = new Date();
  const [stamp] = stampSession(view, { ...actor, who: user, tree: basename(cwd), branch }, now, { mode: "execute", spec });
  const edit = noteEdit({ spec, phase, at: now.toISOString(), by: own.id, note: "Review the completed work.\n" }, actor)(row);
  if (stamp?.op !== "replace" || !("phase" in edit) || !edit.phase.handoff) throw Error("missing worker note");
  const tasks = row.tasks.map(task => closeTask(task, {
    session: own.id, actor, tree: basename(cwd), at: now.toISOString(), evidence: head + " on origin/" + branch,
  }));
  const board = unwrap(port.commit(tip, [
    { path: stamp.path, text: serializeDoc(stamp.doc) },
    { path: phaseDocPath(spec, phase), text: serializeDoc({ ...edit.phase, tasks }) },
  ], "Record the worker handoff"));
  expect(port.push(board, tip).kind).toBe("pushed");
  const expected = unwrap(await previewOwnership(cwd, { action: "release", spec, phase }, deps));
  const request = { spec, phase, head, expected, defaultBranch: "main", docs: "main", note: edit.phase.handoff.note,
    plan: { kind: "joined", recordHead: board }, approvedHeads: { main, board, branch: initial } } as const;
  return { request, port, git, deps, cwd, board, head, initial, main };
}

export async function publishWorker(worker: WorkingCopy, handle: WorkerHandle, generation: string, isolated: Runner) {
  const { request, port, deps, cwd, board, head, initial } = await prepareWorker(worker, handle, isolated);
  const end = await managedEnd(cwd, { action: "handoff", generation, request }, deps);
  expect(end).toMatchObject({ ok: true, value: { kind: "unopened" } });
  const released = port.fetchTip();
  if (released.kind !== "at" || released.sha === board) throw Error("worker registration retained");
  const report = "Crew: needs you 0 · next review fixture handoff " + head;
  return { view: unwrap(readRecordSnapshot(port, released.sha)), head, board, initial, report };
}
