import { basename } from "node:path";
import type { WorkerHandle } from "../crew/worker-ownership";
import type { DecisionPorts, DecisionAuthority, Notice, Receipt } from "./support/crew/intervention";
import { managedCheck } from "./support/crew/managed-tick";
import { managedWorldReader } from "./support/crew/managed-world";
import { questionDocPath, phaseDocPath, specDocPath, validateRecordDoc } from "../plan/kinds";
import { planSourceOf } from "../plan/read-plans";
import { joinedSpecState } from "../plan/state-source";
import { answerPlan } from "../questions/plans";
import { META_PATH, RECORD_LAYOUT } from "../record/layout";
import { viewOfTexts } from "../record/view";
import { writeRecord } from "../record/write";
import { scheduleWorld } from "./support/runtime/codex/world-schedule";
import { sessionDocPath } from "../sessions/session-doc";
import { crewFixture } from "./crew-entry-fixture";
import { observer } from "./crew-observer-fixture";
import { unwrap } from "./crew-tick-fixture";
import { docOf, fakeRecord, seedRecord } from "./fake-record";
import { phaseDoc, questionDoc, sessionDoc, task } from "./record-factories";
import { runtimeSession } from "./runtime-claim-factories";
import type { Tree } from "./tree";

export const path = questionDocPath("alpha", "q1");
function registeredWorker(f: ReturnType<typeof crewFixture>, handle: WorkerHandle, gate: boolean) {
  const { choice, sample } = f;
  const { session, reservation } = handle;
  const actor = { ref: session, host: reservation.machine };
  const writer = sessionDoc({ ...actor, spec: "alpha", who: reservation.user, branch: choice.assignment.branch,
    tree: basename(reservation.cwd), planVersion: 1 });
  const question = { ...questionDoc({ about: gate ? "alpha#1:1.1" : "alpha#1", kind: gate ? "gate" : "question",
    askedBy: session.id, question: "How should we round?", recommend: "Nearest" }), askedBySession: actor };
  const { inputs } = sample;
  const initial = inputs.plans.record;
  if (initial.kind !== "read") throw Error("expected board");
  const record = fakeRecord();
  const phase = phaseDoc({ pr: "A", ...(gate && { tasks: [task({ gate: true, text: "Gate: approve rounding" })] }) });
  const saved = inputs.plans.joined("alpha")!.spec;
  seedRecord(record, {
    ...Object.fromEntries(initial.view.paths().map(key => [key, initial.view.doc(key)])),
    [META_PATH]: { layout: RECORD_LAYOUT }, [specDocPath("alpha")]: { ...saved, layout: RECORD_LAYOUT },
    [phaseDocPath("alpha", "1")]: phase, [path]: question, [sessionDocPath(session)]: writer,
  });
  inputs.snapshot.sessions = [...inputs.snapshot.sessions, runtimeSession(session, { cwd: reservation.cwd, status: "idle" })];
  return { question, record };
}

export async function decisionFixture(tree: Tree, gate = false) {
  const f = crewFixture(tree);
  const { sample, input, ports } = f;
  unwrap(await f.tick());
  const [worker] = await f.stored();
  if (worker?.state !== "owned") throw Error("expected owned worker");
  const { handle } = worker;
  const { record, question } = registeredWorker(f, handle, gate);
  const { inputs } = sample;
  const observed = observer(handle, { activity: "completed", children: { foreground: "clear", yielded: "clear", descendants: "clear" } });
  ports.observers = [observed.port];
  f.request.choices = [];
  const refresh = () => {
    const view = viewOfTexts(new Map(record.filesAt(record.tip)), { kind: "at", sha: record.tip! });
    inputs.plans = planSourceOf({ kind: "read", view, live: true });
    const node = inputs.nodes.get("alpha")!;
    node.phases = inputs.plans.marks("alpha")!;
    inputs.states = new Map(inputs.states).set("alpha", joinedSpecState(node.spec, () => undefined, inputs.plans.joined("alpha")!));
    return view;
  };
  const read = ports.read;
  ports.read = (...args) => { refresh(); return read(...args); };
  const check = () => managedCheck(input, { read: managedWorldReader([], ports.read), observers: ports.observers });
  const row = unwrap(await check()).workers[0];
  if (!row || row.kind === "reconcile" || !row.question?.preview) throw Error("missing registered question " + JSON.stringify(row));
  const binding = row.question.preview.binding;
  const state: { now: number; grant?: DecisionAuthority; receipt?: Receipt } = {
    now: 1000000, grant: { kind: "routine", binding, revision: "r1", answer: "Nearest" },
  };
  const notices: Notice[] = [];
  const decisions: DecisionPorts = {
    writerCurrent: (run, tip) => run.owner.session.id === input.expected.owner.session.id && tip === record.tip,
    record, now: () => state.now, authority: () => state.grant,
    notify: async notice => { notices.push(notice); return { id: notice.id, at: state.now }; },
    reconcile: async () => state.receipt,
  };
  ports.decisions = decisions;
  const tick = () => scheduleWorld(input, [], { ...ports });
  const reply = (text: string) => writeRecord(record, answerPlan({ spec: "alpha", id: "q1", text, by: "anton",
    at: new Date(state.now).toISOString(), ifVersion: row.question?.version }), { validate: validateRecordDoc });
  return { ...f, handle, worker, binding, check, refresh, decisions, controllers: f.state.controllers, state, notices,
    question, record, tick, reply,
    doc: () => docOf(record, path), delegate() {
      state.grant = { kind: "delegated", binding, revision: "r1", answer: "Nearest", delegation: "rounding", intervention: true };
    } };
}
