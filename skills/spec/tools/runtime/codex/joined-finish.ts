import { readdirSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { changeIfUnchanged, createExclusive } from "../../claims/atomic-file";
import { fullCommit } from "../../core/commit";
import { isRecord } from "../../core/frontmatter";
import { gitAt, stateDirIn, type Git } from "../../core/git";
import { parseJson } from "../../core/json";
import { runFileName } from "../../crew/deps";
import { reservationDocument } from "../../crew/reservations-document";
import { withState } from "../../crew/run-state";
import type { WorkerRun } from "../../crew/worker-authority";
import { DEFAULT_PR_GROUP, prBranch } from "../../plan/docs/pr-doc";
import { isLaneGroup } from "../../plan/docs/spec-branch-rules";
import { phaseDocDone, readWritablePlan, type JoinedPlan } from "../../plan/state-source";
import { contains } from "../../publish/managed-lane-git";
import { RECORD_REF } from "../../record/layout";
import { gitRecordPort } from "../../record/ref";
import { readRecordSnapshot, type RecordView } from "../../record/view";
import { sessionDocPath, SESSIONS_FOLDER } from "../../sessions/session-doc";
import { unchangedWriterOrigin } from "../writer-state";
import { confirmationFile } from "./crew-confirmation";
import type { Controller } from "./crew-entry-control";
import { priorDispatchesClosed } from "./joined-close";
import { readEntry } from "./managed-entry-intent";
import { ownedDispatch } from "./worker-dispatch";
import type { InstalledMachine } from "./crew-registry";
import { writerInstance } from "./writer-instance";

interface Close {
  id: string;
  head: string;
  branch: string;
  session: string;
  launch: string;
}

function closed(marker: string, controller: Controller, run: WorkerRun, plan: JoinedPlan): Close | undefined {
  const text = readEntry(marker + ".closed");
  const saved = parseJson(text ?? "");
  const start = parseJson(readEntry(marker) ?? "");
  if (!text || readEntry(marker + ".archived") !== text || !isRecord(saved) || !isRecord(saved.result)
    || !isRecord(start) || typeof start.dispatch !== "string"
    || marker !== confirmationFile({ ...controller, dispatch: start.dispatch }, run)) return;
  const { receipt, head } = saved.result;
  if (!isRecord(receipt) || receipt.action !== "archive" || receipt.outcome !== "acknowledged"
    || typeof head !== "string" || !fullCommit(head)) return;
  const workers = [{ state: "owned", handle: receipt.handle }];
  const row = reservationDocument(JSON.stringify({ schemaVersion: 1, workers }), controller.common)?.[0];
  if (row?.state !== "owned" || !ownedDispatch(marker, row.handle)) return;
  const { session, reservation: r } = row.handle;
  const { target: { id, spec } } = r;
  const phase = plan.phases.find(p => p.id === id);
  const actor = { ref: session, host: r.machine };
  if (!phase?.pr || !isLaneGroup(plan.spec.specBranch, phase.pr) || !phase.handoff?.note
    || !isDeepStrictEqual(phase.handoff.actor, actor) || !isDeepStrictEqual(r.source, run.owner.session.source)
    || r.machine !== run.owner.machine || r.user !== run.owner.user || r.revision !== controller.installation.revision
    || r.generation !== run.generation || r.target.kind !== "execute" || spec !== run.spec || r.run !== run.run) return;
  const branch = prBranch(spec, phase.pr);
  if (!phase.tasks.some(t => t.done && !t.unpushed && isDeepStrictEqual(t.doneBySession, actor)
    && t.evidence === head + " on origin/" + branch)) return;
  return { id, head, branch, session: session.id, launch: r.launchKey };
}

function landed(git: Git, spec: string, rows: Close[]) {
  const destination = prBranch(spec, DEFAULT_PR_GROUP);
  const refs = [...new Set([destination, ...rows.map(r => r.branch)])].map(b => "refs/heads/" + b);
  const result = git.out(["ls-remote", "--refs", "origin", ...refs]);
  if (!result.ok) return false;
  const lines = result.value.split("\n");
  const tip = (branch: string) => lines.find(l => l.endsWith("\trefs/heads/" + branch))?.split("\t")[0];
  return lines.length === refs.length && refs.every(ref => {
    const branch = ref.slice("refs/heads/".length);
    const head = tip(branch);
    const assigned = rows.filter(r => branch === destination || r.branch === branch);
    return !!head && assigned.some(r => r.head === head) && assigned.every(r => contains(git, head, r.head));
  });
}

function verifiedCloses(controller: Controller, run: WorkerRun, initial: RecordView, current: RecordView) {
  const { common } = controller;
  if (!run.spec || !priorDispatchesClosed(common)) return;
  const original = readWritablePlan(initial, run.spec);
  const plan = readWritablePlan(current, run.spec);
  if (!original || !plan || !isDeepStrictEqual(original.spec, plan.spec) || !plan.phases.every(phaseDocDone)
    || plan.questions?.some(q => !q.answer)) return;
  const expected = original.phases.filter(p => !phaseDocDone(p)).map(p => p.id).sort();
  const dir = stateDirIn(common);
  const rows: Close[] = [];
  for (const name of readdirSync(dir).sort()) {
    if (!/^crew-confirm-[a-f0-9]{64}\.json$/.test(name)) continue;
    const row = closed(join(dir, name), controller, run, plan);
    if (!row) return;
    rows.push(row);
  }
  if (expected.length && isDeepStrictEqual(expected, rows.map(r => r.id).sort())
    && new Set(rows.map(r => r.session)).size === rows.length && new Set(rows.map(r => r.launch)).size === rows.length) return rows;
}

export type FinishCrew = (initialTip: string, board: RecordView, valid: () => boolean) => Promise<boolean>;

// The caller holds the machine and workspace leases. The current controller
// and floor must still be valid when its registration is conditionally ended.
export function finishCrew(machine: InstalledMachine, controller: Controller, run: WorkerRun): FinishCrew {
  return async (initialTip, board, valid) => {
    const { common, owner } = controller;
    const git = gitAt(controller.cwd, machine.runner);
    const port = gitRecordPort(git);
    if (!port || !run.spec || board.tip.kind !== "at" || !valid()) return false;
    const initial = readRecordSnapshot(port, initialTip);
    const closes = initial.ok && verifiedCloses(controller, run, initial.value, board);
    const path = sessionDocPath(owner.session);
    const file = stateDirIn(common, "crew", runFileName(run.spec));
    const text = readEntry(file);
    if (!text || !closes || !isDeepStrictEqual(board.paths().filter(p => p.startsWith(SESSIONS_FOLDER)), [path])) return false;
    const next = withState(text, "finished");
    const child = port.commit(board.tip, [{ path, text: undefined }], "record: finish " + run.spec + " crew");
    if (!child.ok || next === text || !await controller.current() || !valid()) return false;
    const attempt = stateDirIn(common, "crew-finish-" + run.generation + ".json");
    const pin = JSON.stringify({ run, instance: writerInstance(file), version: board.version(path), parent: board.tip.sha,
      child: child.value, closes });
    const ready = () => valid() && readEntry(file) === text && readEntry(attempt) === pin
      && isDeepStrictEqual(closes, verifiedCloses(controller, run, initial.value, board)) && landed(git, run.spec!, closes);
    if (!landed(git, run.spec, closes) || !createExclusive(attempt, pin, crypto.randomUUID()) || !ready()) return false;
    port.push(child.value, board.tip);
    const observed = port.fetchTip();
    if (observed.kind !== "at" || observed.sha !== child.value || !await controller.current() || !ready()
      || !unchangedWriterOrigin(git, [child.value + "\t" + RECORD_REF]) || !valid()) return false;
    return changeIfUnchanged(file, text, next) && readEntry(file) === next;
  };
}
