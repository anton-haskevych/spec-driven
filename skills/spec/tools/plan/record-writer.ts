import { questionDocPath } from "./kinds";
import { gitAt } from "../core/git";
import { phaseInFlightFile } from "../core/in-flight";
import { openPark } from "../core/park";
import { isCalendarDay } from "../core/schedule";
import type { SpecFolder } from "../core/spec-folders";
import type { UnparkRequest } from "../phases/park";
import { openQuestionOn } from "../questions/on-phase";
import { answererOf, askerOf, overseersWords } from "../questions/who";
import { diskReader } from "../core/spec-docs";
import { releaseCoverage } from "./ops/confirm-release";
import { takeTasks } from "./ops/split";
import { findPhaseDoc } from "./ops/change";
import { openRecordPark } from "./ops/phase-state";
import { PLAN_INTENTS } from "./plan-intents";
import type { PhaseDeps, PhaseOutcome, PhaseWriter } from "./phase-writer";
import { recordNote, type BoardSeen } from "./record-note";
import { recordPlanCommand, type PlannedIntent } from "./record-plan";
import { signedChange, type RecordWorld } from "./record-send";
import { requestsOf } from "./requested-guide";
import type { TaskRequest } from "../phases/task";
import { recordTick } from "./record-tick";
import type { PhaseDoc } from "./docs/phase-doc";
import type { Placed } from "./ops/placed";
import type { Requests } from "./requested";
import type { JoinedPlan } from "./state-source";
import { withWriteNotice } from "./write-notice";

interface RecordInputs extends BoardSeen { files: PhaseWriter }

// A joined spec: every action writes the record, one batch per command. A park answered here that was
// left in an in-flight file before parks moved onto the record is answered in that file.
export function recordWriter(projectDir: string, spec: SpecFolder, { joined, files, view, unsent }: RecordInputs, deps: PhaseDeps): PhaseWriter {
  const name = spec.name;
  const noticed = (write: (world: RecordWorld) => PhaseOutcome | Promise<PhaseOutcome>) => withWriteNotice(projectDir, joined, deps, write);
  const send = (command: PlannedIntent["command"], args: object, plan: PlannedIntent["plan"], settled?: PlannedIntent["settled"]) =>
    noticed((world) => recordPlanCommand(world, spec, joined, { command, args, plan, settled }, view));
  // A park left on the phase document before questions moved to their own documents.
  const sendUnpark = (request: UnparkRequest) => {
    const intent = { spec: name, phase: request.phase, answer: request.asOverseer ? overseersWords(request.answer) : request.answer, at: request.at };
    return send("unpark", intent, (see) => PLAN_INTENTS.unpark.plan(intent, see));
  };
  return {
    tick: (request) => noticed((world) => recordTick(world, name, joined, request)),
    ...planEdits(name, joined, send),
    task: (request) => noticed((world) => recordTask(world, spec, { joined, view }, request, requestsOf(projectDir, spec, deps.runner))),
    deployed(request) {
      if (!isCalendarDay(request.day)) return { kind: "invalid", reason: `--date "${request.day}" is not a date; use YYYY-MM-DD` };
      const phase = findPhaseDoc(joined, request.phase);
      if (typeof phase === "string") return { kind: "invalid", reason: phase };
      const intent = { ...request, spec: name, phase: phase.id, coverage: releaseCoverage(phase) };
      return send("confirm-release", intent, (see) => PLAN_INTENTS["confirm-release"].plan(intent, see));
    },
    park(request) {
      const inFile = fileParkOf(spec, joined, request.phase);
      if (inFile) return { kind: "invalid", reason: `Phase ${inFile.phase} is already parked on "${inFile.question}"; ask both in one question` };
      const intent = { spec: name, phase: request.phase, question: request.question, ...(request.recommend ? { recommend: request.recommend } : {}), at: request.at, by: askerOf(deps.env, projectDir), ...(request.fromCloud && { fromCloud: true }) };
      return send("ask", intent, (see) => PLAN_INTENTS.ask.plan(intent, see));
    },
    note: (request) => noticed((world) => recordNote(world, spec, { joined, view, unsent }, request, askerOf(deps.env, projectDir))),
    unpark(request): PhaseOutcome | Promise<PhaseOutcome> {
      const phase = findPhaseDoc(joined, request.phase);
      const question = typeof phase !== "string" ? openQuestionOn(joined, phase.id) : undefined;
      if (typeof phase !== "string" && !question) {
        if (openRecordPark(phase)) return sendUnpark(request);
        if (fileParkOf(spec, joined, request.phase)) return files.unpark(request);
      }
      const version = question && view?.version(questionDocPath(name, question.id));
      const target = question && version ? { id: question.id, ifVersion: version } : { phase: request.phase };
      const intent = { spec: name, ...target, text: request.answer, at: request.at, by: answererOf(gitAt(projectDir, deps.runner), request.asOverseer) };
      return send("answer", intent, (see) => PLAN_INTENTS.answer.plan(intent, see));
    },
  };
}

type SendEdit = (command: PlannedIntent["command"], args: object, plan: PlannedIntent["plan"], settled?: PlannedIntent["settled"]) => Promise<PhaseOutcome>;

function planEdits(name: string, joined: JoinedPlan, send: SendEdit): Pick<PhaseWriter, "add" | "split" | "move" | "set"> {
  return {
    add(request) {
      const intent = { spec: name, title: request.title, ...(request.after ? { after: request.after } : {}), edges: request.edges, tasks: [...(request.tasks ?? [])] };
      return send("addPlaced", intent, (see) => PLAN_INTENTS.addWork.plan(intent, see), ([phase]) => ({ ...intent, at: placeOf(phase!) }));
    },
    split(request) {
      const phase = findPhaseDoc(joined, request.id);
      if (typeof phase === "string") return { kind: "invalid", reason: phase };
      const selected = takeTasks(phase, request.titles.map((_, i) => [...request.items.get(i) ?? []]));
      if (typeof selected === "string") return { kind: "invalid", reason: selected };
      const intent = { spec: name, id: phase.id, titles: [...request.titles], items: selected.map(part => part.map(task => task.id)) };
      return send("splitPlaced", intent, (see) => PLAN_INTENTS.splitWork.plan(intent, see), (parts) => ({ ...intent, at: parts.map(placeOf) }));
    },
    move(request) {
      const intent = { spec: name, tasks: [...request.tasks], to: request.to, ...(request.from ? { from: request.from } : {}) };
      return send("moveWork", intent, (see) => PLAN_INTENTS.moveWork.plan(intent, see));
    },
    set(request) {
      const intent = { spec: name, phase: request.phase, fields: request.fields };
      return send("setWork", intent, (see) => PLAN_INTENTS.setWork.plan(intent, see));
    },
  };
}

async function recordTask(world: RecordWorld, spec: SpecFolder, { joined, view }: Pick<RecordInputs, "joined" | "view">, request: TaskRequest, requested: Requests): Promise<PhaseOutcome> {
  const intent = { spec: spec.name, ...request }, covered = { ...intent, requested };
  const isPlain = request.action === "add" || !Object.keys(requested).length;
  const outcome = await recordPlanCommand(world, spec, joined, isPlain ? { command: "task", args: intent, plan: (see) => PLAN_INTENTS.task.plan(intent, see) }
    : { command: "taskCovered", args: covered, plan: (see) => PLAN_INTENTS.taskCovered.plan(covered, see) }, view);
  // To leave a task as it is can be the answer to an edit of it that found no place.
  if (outcome.kind === "unchanged") world.changes?.settle(signedChange(world, "task", intent).settles);
  return outcome;
}

const placeOf = ({ id, file }: PhaseDoc): Placed => ({ id, file });

function fileParkOf(spec: SpecFolder, joined: JoinedPlan, rawPhase: string): { phase: string; question: string } | undefined {
  const phase = findPhaseDoc(joined, rawPhase);
  if (typeof phase === "string") return undefined;
  const open = openPark(diskReader(spec.dir)(phaseInFlightFile(phase.id)) ?? "");
  return open ? { phase: phase.id, question: open.question } : undefined;
}
