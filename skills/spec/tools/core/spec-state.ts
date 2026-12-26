import { readReasons, type WaitReasons } from "./wait-reasons";
import { readWork, type WorkKind } from "./work-kind";
import { historyFrom, HISTORY } from "../plan/revision/history";
import { isGateKind, type GateKind } from "./gate";
import { readInFlight, type InFlightNote } from "./in-flight";
import { parseFrontmatter, stringField, type FrontmatterData } from "./frontmatter";
import { parsePhaseEdges, type PhaseEdges } from "./phase-edges";
import { onDemand } from "./on-demand";
import { summarizePhaseEntry, type PhaseEntrySummary } from "./phase-entry";
import { parsePhaseTitle } from "./phase-title";
import { readSchedule, type Schedule } from "./schedule";
import { parsePhaseLines, type PhaseLine } from "./progress";
import { docsOf, type AnySpec, type ReadSpecFile } from "./spec-docs";
import type { Spec } from "./spec-folders";

export interface PhaseState {
  pendingPush?: boolean;
  id: string;
  name: string;
  done: boolean;
  deployed: boolean;
  // Every current task is in a delivery verified on the default branch. Only the record can say so.
  merged?: boolean;
  // An earlier release carried part of it, and finished work waits for the next one.
  unshipped?: boolean;
  openAfterDeploy?: boolean;
  deployedOn?: string;
  pointer: string;
  edges: PhaseEdges;
  entry?: string;
  liveTasks?: { record: string; end?: number; lines?: string[]; prose?: string };
  // Worked out when somebody reads it: a command loads every phase there is and shows the text of a few.
  readonly summary?: PhaseEntrySummary;
  schedule: Schedule;
  work?: WorkKind;
  why?: WaitReasons;
  code: boolean;
  playbook?: string;
  // Metadata like code and playbook, never an edge: it doesn't decide whether a spec uses declared edges.
  gate?: GateKind;
  // It needs something that a machine in Claude's cloud doesn't have, so it is built on a person's computer.
  cloud?: false;
}

// Whether nothing of a phase is left to do or to send. Merged, shipped and landed are other questions (plan/delivery-history.ts,
// crew/landed-work.ts).
export const phaseFinished = ({ done, pendingPush }: Pick<PhaseState, "done" | "pendingPush">): boolean => done && !pendingPush;

export interface SpecState<S extends Spec = Spec> {
  fileProgress?: string;
  unreadableHistory?: true;
  fileRevision?: NonNullable<ReturnType<typeof historyFrom>>;
  preferredOrder?: string[][];
  spec: S;
  hasProgress: boolean;
  phases: PhaseState[];
  inFlight?: InFlightNote[];
  // Has a reviews/ folder. Only a load from disk knows; undefined counts as reviewed.
  reviewed?: boolean;
}

export function loadSpecStateFromFiles<S extends AnySpec>(spec: S, read?: ReadSpecFile): SpecState<S> {
  const docs = docsOf(spec);
  return { ...specStateFrom(spec, read ?? docs.read), reviewed: docs.has("reviews") };
}

export function specStateFrom<S extends Spec>(spec: S, read: ReadSpecFile): SpecState<S> {
  const progress = read("progress.md");
  const phases = parsePhaseLines(progress ?? "").map((line, index) => loadPhase(read, line, index));
  const history = read(HISTORY);
  const fileRevision = historyFrom(history);
  return { spec, fileProgress: progress, hasProgress: progress !== undefined, phases, inFlight: readInFlight(read, phases),
    ...(history !== undefined && !fileRevision && { unreadableHistory: true }),
    ...(fileRevision && { fileRevision, preferredOrder: fileRevision.order }) };
}

function loadPhase(read: ReadSpecFile, line: PhaseLine, index: number): PhaseState {
  const entry = read(line.pointer);
  const parsed = entry === undefined ? undefined : parseFrontmatter(entry);
  const data = parsed?.kind === "ok" ? parsed.data : undefined;
  const body = parsed?.kind === "ok" ? parsed.body : entry;
  const summary = onDemand(() => body === undefined ? undefined : summarizePhaseEntry(body));
  return {
    ...parsePhaseTitle(line.title, String(index + 1)),
    done: line.done,
    deployed: line.deployed,
    ...(line.deployedOn ? { deployedOn: line.deployedOn } : {}),
    pointer: line.pointer,
    edges: parsePhaseEdges(data),
    entry,
    get summary() { return summary(); },
    schedule: data ? readSchedule(data) : { problems: [] },
    why: readReasons(data?.why),
    ...readWork(data?.work, data?.code !== false),
    playbook: data ? stringField(data, "playbook") : undefined,
    ...(isGateKind(data?.gate) ? { gate: data.gate } : {}),
    ...staysOffCloud(data),
  };
}


// Its file says so, also when the rest of the plan is on the board.
export const staysOffCloud = (data: FrontmatterData | undefined): Pick<PhaseState, "cloud"> => data?.cloud === false ? { cloud: false } : {};
