import { wholeNotes, workerNotes } from "../../context/in-flight";
import { closedWork } from "../../crew/closed-work";
import { foundOnBoard } from "../../crew/finished-work";
import { occupies, wasBegunBefore, type Worker } from "../../crew/rules/crews";
import type { CrewStore } from "../../crew/actions/worker-row";
import type { PhaseDoc } from "../../plan/docs/phase-doc";
import { noteDigest } from "../../plan/ops/note-baseline";
import { noteEdit } from "../../plan/ops/phase-state";
import { closeTask } from "../../plan/ops/tick";
import { joinedSpecState } from "../../plan/state-source";
import { aboutPhase, type QuestionDoc } from "../../questions/question-doc";
import { NOTES_LAYOUT } from "../../record/layout";
import { phaseDoc, questionDoc, specDoc, task } from "../record-factories";
import { names, type Sent, type Session } from "./fake-hosts";
import { titleOf, type Phase } from "./plan";

// Setup that changes something outside Git, such as an email that is sent. It can't be taken back, and whoever goes on sees
// only what reaches them.

// The rules under test. A story breaks one to see that it is noticed.
export const RESTART_RULES = {
  stopped: (workers: readonly Worker[], phase: Phase) => closedWork({ ok: true, value: workers }, []).stopped({ spec: phase.spec, phase: phase.id }),
  begunBefore: wasBegunBefore,
  // What the pack of a worker says about its phase.
  delivered(plan: Board, { spec, id }: Phase): string {
    const state = joinedSpecState({ name: spec }, () => undefined, { ...plan, spec: specDoc({ name: spec, layout: NOTES_LAYOUT }) });
    return wholeNotes(workerNotes(state, state.phases.find((phase) => phase.id === id)!).selected);
  },
};
export type RestartRules = typeof RESTART_RULES;

interface Board { phases: PhaseDoc[]; questions: QuestionDoc[] }
interface Setup extends Board { note?: string; askedAbout?: string }
// What a session knows, also after somebody woke it again.
interface Mind { read: string; begunBefore: boolean; noted: Set<string>; changed: Set<string> }

export type Does = "notes a change" | "makes a change" | "makes a change unnoted" | "finishes" | "asks";
const INTERRUPTED: readonly string[] = ["notes a change", "makes a change", "makes a change unnoted"];
export const breaksOff = (does: string): does is Exclude<Does, "finishes" | "asks"> => INTERRUPTED.includes(does);
const MOST = 2;

export function outsideChanges({ store, now, rules, violations, named }: { store: CrewStore; now(): number; rules: RestartRules; violations: string[]; named: ReadonlySet<string> }) {
  const setups = new Map<string, Setup>(), minds = new Map<string, Mind>(), became = new Map<string, "ticked" | "asked">();
  // Everything that ever happened out there.
  const happened: string[] = [];
  const time = () => new Date(now()).toISOString();
  const of = (phase: Phase) => setups.get(titleOf(phase));

  function mindOf(session: Session, phase: Phase, setup: Setup): Mind {
    const known = minds.get(session.id);
    if (known) return known;
    const crews = store.read(), row = crews.workers.find((worker) => names(worker.session, session.id));
    const mind: Mind = { read: rules.delivered(setup, phase), begunBefore: row !== undefined && rules.begunBefore(crews, row), noted: new Set(), changed: new Set() };
    if (setup.note && !mind.read.includes(setup.note)) violations.push(`the note of ${titleOf(phase)} didn't reach ${session.id}`);
    minds.set(session.id, mind);
    return mind;
  }

  function note(setup: Setup, { spec, id }: Phase, text: string, by: string): void {
    const doc = setup.phases[0]!, edited = noteEdit({ spec, phase: id, note: text, at: time(), by, basedOn: { note: noteDigest(doc.handoff), tip: "t1" } })(doc);
    if ("refused" in edited) throw Error(edited.refused);
    if ("phase" in edited) setup.phases = [edited.phase];
    setup.note = text;
  }

  function change(phase: Phase, id: string): void {
    const what = `change ${id} of ${titleOf(phase)}`;
    if (happened.includes(what)) violations.push(`${what} was made twice`);
    happened.push(what);
  }

  function tick(setup: Setup, phase: Phase, id: string, session: Session): void {
    const [doc] = setup.phases;
    setup.phases = [{ ...doc!, tasks: doc!.tasks.map((each) => each.id === id ? closeTask(each, { at: time(), tree: session.cwd, evidence: "seen", session: session.id }) : each) }];
    phase.done = setup.phases[0]!.tasks.every(({ done }) => done);
    became.set(session.id, "ticked");
  }

  function ask(setup: Setup, phase: Phase, id: string, session: Session): "over" {
    setup.questions.push(questionDoc({ id: `q${setup.questions.length + 1}`, about: aboutPhase(phase.spec, phase.id), askedAt: time() }));
    setup.askedAbout = id;
    phase.asked = true;
    if (!became.has(session.id)) became.set(session.id, "asked");
    return "over";
  }

  // An agent that follows its text, until it is interrupted or has nothing more to do. It knows what it read and did itself,
  // and where to look only from a note or an answer.
  function work(session: Session, phase: Phase, does: Does): "goes on" | "over" {
    const setup = of(phase)!, mind = mindOf(session, phase, setup);
    for (const { id } of setup.phases[0]!.tasks.filter(({ done }) => !done)) {
      const says = `Making change ${id}. Its outbox shows whether it happened.`;
      if (does === "asks") return ask(setup, phase, id, session);
      if (!mind.changed.has(id)) {
        const canLook = mind.read.includes(says) || (setup.askedAbout === id && !phase.asked);
        if (canLook && happened.includes(`change ${id} of ${titleOf(phase)}`)) { tick(setup, phase, id, session); continue; }
        if (!canLook && !mind.noted.has(id) && mind.begunBefore) return ask(setup, phase, id, session);
        if (does !== "makes a change unnoted") { note(setup, phase, says, session.id); mind.noted.add(id); }
        if (does === "notes a change") return "goes on";
        change(phase, id);
        mind.changed.add(id);
        if (does !== "finishes") return "goes on";
      }
      tick(setup, phase, id, session);
    }
    return phase.done ? "over" : "goes on";
  }

  // By what its sessions did, not by what was found at their end.
  function triesInVain({ spec, id }: Pick<Phase, "spec" | "id">): number {
    const tries = store.read().workers.filter((row) => row.spec === spec && row.target === id && row.run !== undefined && row.state === "ended")
      .map(({ session }) => [...became].find(([known]) => names(session, known))?.[1]);
    return tries.slice(tries.lastIndexOf("ticked") + 1).filter((became) => became !== "asked").length;
  }

  return {
    work, happened, triesInVain,
    has: (phase: Phase) => of(phase) !== undefined,
    isStopped: (workers: readonly Worker[], phase: Phase) => of(phase) !== undefined && rules.stopped(workers, phase),
    mayRest: (phase: Phase) => of(phase) !== undefined && triesInVain(phase) >= MOST,
    foundAtEnd: (phase: Phase, { madeAt }: Pick<Worker, "madeAt">) => { const setup = of(phase); return setup && foundOnBoard(setup, phase.id, madeAt); },
    wrongToStart({ title, wakes, tells }: Sent): string[] {
      const row = store.read().workers.find((worker) => occupies(worker) && worker.title === title);
      if (!row || wakes || tells || !setups.has(title) || named.has(row.id) || triesInVain({ spec: row.spec, id: row.target }) < MOST) return [];
      return [`${title} was started again after ${MOST} tries without a finished task`];
    },
    // A phase of two tasks, each with a change of its own.
    add(plan: Phase[], spec: string): Phase {
      const phase: Phase = { spec, id: "setup", group: "setup", work: "setup", needs: [], done: false, asked: false, edits: 0 };
      plan.push(phase);
      setups.set(titleOf(phase), { phases: [phaseDoc({ id: "setup", work: "setup", code: false, tasks: ["a", "b"].map((id) => task({ id })) })], questions: [] });
      return phase;
    },
  };
}
