import type { UnsentChange } from "../record/unsent";
import type { RecordView } from "../record/view";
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
import { findPhaseDoc } from "./ops/change";
import { basedOn } from "./ops/note-baseline";
import { openRecordPark } from "./ops/phase-state";
import { PLAN_INTENTS } from "./plan-intents";
import type { PhaseDeps, PhaseOutcome, PhaseWriter } from "./phase-writer";
import { recordPlanCommand, type PlannedIntent } from "./record-plan";
import type { RecordWorld } from "./record-send";
import { recordTick } from "./record-tick";
import type { JoinedPlan } from "./state-source";
import { withWriteNotice } from "./write-notice";

interface RecordInputs {
  joined: JoinedPlan;
  files: PhaseWriter;
  view: RecordView | undefined;
  // What this computer changed and the record itself doesn't have. `joined` and `view` show it.
  unsent: readonly UnsentChange[];
}

// A joined spec: every action writes the record, one batch per command. A park answered here that was
// left in an in-flight file before parks moved onto the record is answered in that file.
export function recordWriter(projectDir: string, spec: SpecFolder, { joined, files, view, unsent }: RecordInputs, deps: PhaseDeps): PhaseWriter {
  const name = spec.name;
  const noticed = (write: (world: RecordWorld) => PhaseOutcome | Promise<PhaseOutcome>) => withWriteNotice(projectDir, joined, deps, write);
  const send = (command: PlannedIntent["command"], args: object, plan: PlannedIntent["plan"]) =>
    noticed((world) => recordPlanCommand(world, spec, joined, { command, args, plan }));
  // A park left on the phase document before questions moved to their own documents.
  const sendUnpark = (request: UnparkRequest) => {
    const intent = { spec: name, phase: request.phase, answer: request.asOverseer ? overseersWords(request.answer) : request.answer, at: request.at };
    return send("unpark", intent, (see) => PLAN_INTENTS.unpark.plan(intent, see));
  };
  return {
    tick: (request) => noticed((world) => recordTick(world, name, joined, request)),
    add(request) {
      const intent = { spec: name, title: request.title, ...(request.after ? { after: request.after } : {}), edges: request.edges, tasks: [...(request.tasks ?? [])] };
      return send("add", intent, (see) => PLAN_INTENTS.add.plan(intent, see));
    },
    split(request) {
      const intent = { spec: name, id: request.id, titles: [...request.titles], items: request.titles.map((_, index) => [...(request.items.get(index) ?? [])]) };
      return send("split", intent, (see) => PLAN_INTENTS.split.plan(intent, see));
    },
    move(request) {
      const intent = { spec: name, tasks: [...request.tasks], to: request.to, ...(request.from ? { from: request.from } : {}) };
      return send("move", intent, (see) => PLAN_INTENTS.move.plan(intent, see));
    },
    set(request) {
      const intent = { spec: name, phase: request.phase, fields: request.fields };
      return send("set", intent, (see) => PLAN_INTENTS.set.plan(intent, see));
    },
    task(request) {
      const intent = { spec: name, ...request };
      return send("task", intent, (see) => PLAN_INTENTS.task.plan(intent, see));
    },
    deployed(request) {
      if (!isCalendarDay(request.day)) return { kind: "invalid", reason: `--date "${request.day}" is not a date; use YYYY-MM-DD` };
      const intent = { spec: name, phase: request.phase, day: request.day };
      return send("deployed", intent, (see) => PLAN_INTENTS.deployed.plan(intent, see));
    },
    park(request) {
      const inFile = fileParkOf(spec, joined, request.phase);
      if (inFile) return { kind: "invalid", reason: `Phase ${inFile.phase} is already parked on "${inFile.question}"; ask both in one question` };
      const intent = { spec: name, phase: request.phase, question: request.question, ...(request.recommend ? { recommend: request.recommend } : {}), at: request.at, by: askerOf(deps.env, projectDir), ...(request.fromCloud && { fromCloud: true }) };
      return send("ask", intent, (see) => PLAN_INTENTS.ask.plan(intent, see));
    },
    note(request) {
      return noticed((world) => {
        const by = world.actor?.ref.id ?? askerOf(deps.env, projectDir);
        const found = findPhaseDoc(joined, request.phase), phase = typeof found === "string" ? request.phase : found.id;
        const base = view && typeof found !== "string" ? basedOn(found.handoff, { spec: name, phase }, view, unsent) : undefined;
        const intent = { spec: name, phase, ...(request.note === undefined ? {} : { note: request.note }), at: request.at, by, ...(base && { basedOn: base }) };
        return recordPlanCommand(world, spec, joined, { command: "note", args: intent, plan: (see) => PLAN_INTENTS.note.plan(intent, see, world.actor) });
      });
    },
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

function fileParkOf(spec: SpecFolder, joined: JoinedPlan, rawPhase: string): { phase: string; question: string } | undefined {
  const phase = findPhaseDoc(joined, rawPhase);
  if (typeof phase === "string") return undefined;
  const open = openPark(diskReader(spec.dir)(phaseInFlightFile(phase.id)) ?? "");
  return open ? { phase: phase.id, question: open.question } : undefined;
}
