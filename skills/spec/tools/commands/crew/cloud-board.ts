import { SETTINGS_FILE, loadSettings } from "../../playbook/settings";
import { isoDay, isoTimestamp } from "../../core/schedule";
import { evidenceLine } from "../../crew/rules/cloud-evidence";
import { passedGates } from "../../crew/rules/cloud-question";
import type { Worker } from "../../crew/rules/crews";
import type { CarryPorts, QuestionNow } from "../../crew/actions/carry-cloud";
import { displacedNotes, madeIn, SETTLES_IT } from "../../plan/displaced-changes";
import { basedOn } from "../../plan/ops/note-baseline";
import type { BoardSeen } from "../../plan/record-note";
import type { ChangesHere } from "../../record/changes-here";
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
  // The same with where it was read, as the write will find it.
  boardSeen(worker: Worker): BoardSeen | undefined;
  changes(worker: Worker): Pick<ChangesHere, "displaced"> | undefined;
  // Writes as that worker.
  writerFor(worker: Worker): PhaseWriter;
  // The main folder of its clone. What the project passes by itself is read there: a worker's own commits can't change it.
  mainFolder(worker: Worker): string | undefined;
  report(worker: Worker, line: string): void;
}

type BoardPorts = Pick<CarryPorts, "phases" | "tick" | "isOnBoard" | "askOnBoard" | "passGates" | "askApproval" | "note" | "noteNow" | "tellDisplaced">;

const phaseIn = (plan: JoinedPlan | undefined, { target }: Worker) => plan?.phases.find(({ id }) => id === target);

export function cloudBoard({ deps, planOf, boardSeen, changes, writerFor, mainFolder, report }: BoardOf): BoardPorts {
  const gatesOf = (worker: Worker) => {
    const plan = planOf(worker), phase = phaseIn(plan, worker), main = mainFolder(worker);
    const passesItself = phase?.gate !== undefined && main !== undefined && loadSettings(main, deps.runner).crew.selfApprove.includes(phase.gate);
    return { plan, ...passedGates(phase?.tasks ?? [], { passesItself, isApproved: (task) => plan !== undefined && approvalOf(plan, worker.target, task) !== undefined }) };
  };
  return {
    phases: (worker) => planOf(worker)?.phases,
    tick: async (worker, { id, sha, saw }) => refusalOf(await writerFor(worker).tick({ phase: worker.target, selector: id,
      ...(saw === undefined ? { commit: sha } : { evidence: evidenceLine({ saw, sha }, isoDay(deps.now())) }) })),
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
    noteNow(worker) {
      const seen = boardSeen(worker), note = phaseIn(seen?.joined, worker)?.handoff, base = seen?.view && basedOn(note, { spec: worker.spec, phase: worker.target }, seen.view, seen.unsent);
      return { ...(note && { text: note.note }), ...(base && { basedOn: base }) };
    },
    async note(worker, { text, at, basedOn: base }) {
      const kept = await writerFor(worker).note({ phase: worker.target, note: text, at, ...(base && { basedOn: base }) });
      // Trying again changes nothing about that, and the worker has to end.
      if (kept.kind === "invalid") report(worker, `its last words are on no board (${kept.reason}): ${text}`);
      return kept.kind === "refused" ? kept.reason : undefined;
    },
    tellDisplaced(worker) {
      const [own] = displacedNotes(changes(worker), worker.spec, worker.target).filter((each) => madeIn(each) === worker.session);
      if (own) report(worker, `its last words are not on the board (${own.reason}). ${SETTLES_IT}`);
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
