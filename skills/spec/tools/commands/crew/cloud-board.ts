import { SETTINGS_FILE, loadSettings } from "../../playbook/settings";
import { isoDay, isoTimestamp } from "../../core/schedule";
import { passedGates } from "../../crew/rules/cloud-question";
import type { Worker } from "../../crew/rules/crews";
import type { EndPorts } from "../../crew/actions/deliver-cloud";
import type { CarryPorts } from "../../crew/actions/carry-cloud";
import type { QuestionNow } from "../../crew/actions/talk-to-cloud";
import type { JoinedPlan } from "../../plan/state-source";
import type { PhaseOutcome, PhaseWriter } from "../../plan/phase-writer";
import { approvalOf } from "../../questions/gate";
import { isOverseers } from "../../questions/who";
import { openQuestionOn, questionsOn } from "../../questions/on-phase";
import type { QuestionDoc } from "../../questions/question-doc";
import type { CrewDeps } from "../../crew/deps";

// What a crew writes on the board for its cloud workers, and what it reads there about them.

export interface BoardOf {
  deps: Pick<CrewDeps, "now" | "runner">;
  planOf(worker: Worker): JoinedPlan | undefined;
  // Writes as that worker.
  writerFor(worker: Worker): PhaseWriter;
  // The main folder of its clone. What the project passes by itself is read there: a worker's own commits can't change it.
  mainFolder(worker: Worker): string | undefined;
  report(worker: Worker, line: string): void;
}

type BoardPorts = Pick<CarryPorts, "phases" | "tick" | "isOnBoard" | "askOnBoard"> & Pick<EndPorts, "passGates" | "askApproval" | "note" | "noteNow">;

const phaseIn = (plan: JoinedPlan | undefined, { target }: Worker) => plan?.phases.find(({ id }) => id === target);

export function cloudBoard({ deps, planOf, writerFor, mainFolder, report }: BoardOf): BoardPorts {
  const gatesOf = (worker: Worker) => {
    const plan = planOf(worker), phase = phaseIn(plan, worker), main = mainFolder(worker);
    const passesItself = phase?.gate !== undefined && main !== undefined && loadSettings(main, deps.runner).crew.selfApprove.includes(phase.gate);
    return { plan, ...passedGates(phase?.tasks ?? [], { passesItself, isApproved: (task) => plan !== undefined && approvalOf(plan, worker.target, task) !== undefined }) };
  };
  return {
    phases: (worker) => planOf(worker)?.phases,
    tick: async (worker, { id, sha }) => refusalOf(await writerFor(worker).tick({ phase: worker.target, selector: id, commit: sha })),
    async passGates(worker) {
      for (const { task, isApproved } of gatesOf(worker).passed) {
        const evidence = isApproved ? {} : { evidence: `self-approved per ${SETTINGS_FILE} crew.self-approve, ${isoDay(deps.now())}` };
        const refused = refusalOf(await writerFor(worker).tick({ phase: worker.target, selector: task.id, ...evidence }));
        if (refused) return refused;
        if (!isApproved) report(worker, `Say if wrong: ${task.id} "${task.text}" self-approved (crew.self-approve)`);
      }
      return undefined;
    },
    async askApproval(worker) {
      const { plan, waits } = gatesOf(worker);
      if (!plan || !waits || openQuestionOn(plan, worker.target)) return undefined;
      return refusalOf(await writerFor(worker).park({ phase: worker.target, question: waits.text, at: isoTimestamp(deps.now()) }));
    },
    isOnBoard: (worker) => phaseIn(planOf(worker), worker)?.tasks.some(({ done }) => !done) === true,
    askOnBoard: async (worker, asked) => refusalOf(await writerFor(worker).park({ phase: worker.target, ...asked, fromCloud: true })),
    noteNow: (worker) => phaseIn(planOf(worker), worker)?.handoff?.note,
    async note(worker, text) {
      const kept = await writerFor(worker).note({ phase: worker.target, note: text, at: isoTimestamp(deps.now()) });
      // Trying again changes nothing about that, and the worker has to end.
      if (kept.kind === "invalid") report(worker, `its last words are on no board (${kept.reason}): ${text}`);
      return kept.kind === "refused" ? kept.reason : undefined;
    },
  };
}

export function questionOnBoard(plan: JoinedPlan | undefined, { target, session }: Pick<Worker, "target" | "session">, askedAt: string): QuestionNow {
  const asked = plan && questionsOn(plan, target).findLast((doc: QuestionDoc) => doc.askedBy === session && doc.askedAt === askedAt);
  if (!asked) return { kind: "gone" };
  return asked.answer ? { kind: "answered", question: asked.question, words: asked.answer.text, ...(!isOverseers(asked.answer.by) && { by: asked.answer.by }) } : { kind: "open" };
}

function refusalOf(outcome: PhaseOutcome): string | undefined {
  return outcome.kind === "refused" || outcome.kind === "invalid" ? outcome.reason : undefined;
}
