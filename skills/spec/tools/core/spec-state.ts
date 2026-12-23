import { existsSync } from "node:fs";
import { fileHistory } from "../plan/revision/history";
import { join } from "node:path";
import { readTextIfExists } from "./files";
import { isGateKind, type GateKind } from "./gate";
import { readInFlight, type InFlightNote } from "./in-flight";
import { parseFrontmatter, stringField } from "./frontmatter";
import { parsePhaseEdges, type PhaseEdges } from "./phase-edges";
import { summarizePhaseEntry, type PhaseEntrySummary } from "./phase-entry";
import { parsePhaseTitle } from "./phase-title";
import { readSchedule, type Schedule } from "./schedule";
import { parsePhaseLines, type PhaseLine } from "./progress";
import type { SpecFolder } from "./spec-folders";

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
  summary?: PhaseEntrySummary;
  schedule: Schedule;
  code: boolean;
  playbook?: string;
  // Metadata like code and playbook, never an edge: it doesn't decide whether a spec uses declared edges.
  gate?: GateKind;
}

export interface SpecState {
  fileRevision?: NonNullable<ReturnType<typeof fileHistory>>;
  preferredOrder?: string[][];
  spec: SpecFolder;
  hasProgress: boolean;
  phases: PhaseState[];
  inFlight?: InFlightNote[];
  // Has a reviews/ folder. Only a load from disk knows; undefined counts as reviewed.
  reviewed?: boolean;
}

export type ReadSpecFile = (pathInSpec: string) => string | undefined;

export function loadSpecStateFromFiles(spec: SpecFolder, read = diskReader(spec.dir)): SpecState {
  return { ...specStateFrom(spec, read), reviewed: existsSync(join(spec.dir, "reviews")) };
}

export function diskReader(specDir: string): ReadSpecFile {
  return (pathInSpec) => readTextIfExists(join(specDir, pathInSpec));
}

export function specStateFrom(spec: SpecFolder, read: ReadSpecFile): SpecState {
  const progress = read("progress.md");
  const phases = parsePhaseLines(progress ?? "").map((line, index) => loadPhase(read, line, index));
  const fileRevision = fileHistory(read);
  return { spec, hasProgress: progress !== undefined, phases, inFlight: readInFlight(read, phases),
    ...(fileRevision && { fileRevision, preferredOrder: fileRevision.order }) };
}

function loadPhase(read: ReadSpecFile, line: PhaseLine, index: number): PhaseState {
  const entry = read(line.pointer);
  const parsed = entry === undefined ? undefined : parseFrontmatter(entry);
  const data = parsed?.kind === "ok" ? parsed.data : undefined;
  const body = parsed?.kind === "ok" ? parsed.body : entry;
  return {
    ...parsePhaseTitle(line.title, String(index + 1)),
    done: line.done,
    deployed: line.deployed,
    ...(line.deployedOn ? { deployedOn: line.deployedOn } : {}),
    pointer: line.pointer,
    edges: parsePhaseEdges(data),
    entry,
    summary: body === undefined ? undefined : summarizePhaseEntry(body),
    schedule: data ? readSchedule(data) : { problems: [] },
    code: data?.code !== false,
    playbook: data ? stringField(data, "playbook") : undefined,
    ...(isGateKind(data?.gate) ? { gate: data.gate } : {}),
  };
}

