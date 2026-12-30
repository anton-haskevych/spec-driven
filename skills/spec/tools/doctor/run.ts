import type { AnySpec } from "../core/spec-docs";
import { projectWaits } from "../plan/wait-graph";
import type { WaitGraph } from "../ready/work-waits";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { markdownFilesIn, readTextIfExists } from "../core/files";
import { inFlightFilesIn } from "../core/in-flight";
import { parsePhaseLines } from "../core/progress";
import type { SpecFolder } from "../core/spec-folders";
import { graphIssues } from "../graph/checks";
import { isoDay } from "../core/schedule";
import { allowedStatuses } from "../core/taxonomy";
import type { SpecNode } from "../graph/nodes";
import { loadGates } from "../playbook/gates";
import { loadPlaybooks } from "../playbook/playbooks";
import type { PlanSource } from "../plan/read-plans";
import { recordViewOf } from "../record/read";
import type { Issue } from "./issue";
import { joinedSpecIssues } from "./joined";
import { checkLedgerEntry, checkLedgerIndex, checkSupersededRows, liveSuccessor } from "./ledger";
import { gateIssues } from "./gates";
import { phaseEdgeIssues } from "./phase-edges";
import { phaseGateIssues } from "./phase-gates";
import { phaseScheduleIssues, specOverdueIssues } from "./schedule";
import { taskPhaseIssues } from "./task-phases";
import { requestedIssues } from "./requested";
import { phasePlaybookIssues } from "./playbooks";
import { checkIndentedPhaseLines, checkInFlight, checkPhases } from "./phases";
import { checkSpecMeta } from "./spec-meta";

export interface DoctorContext {
  projectDir: string;
  statuses: readonly string[];
  nodes: ReadonlyMap<string, SpecNode<AnySpec>>;
  gates?: ReadonlyMap<string, string[]>;
  today: string;
  playbooks: ReadonlySet<string>;
  plans: PlanSource;
  readOnlyBoard?: boolean;
  waits?: () => WaitGraph;
}

export function doctorContext(projectDir: string, plans: PlanSource, { nodes, readOnlyBoard }: { nodes: DoctorContext["nodes"]; readOnlyBoard?: boolean }): DoctorContext {
  let graph: WaitGraph | undefined;
  return { projectDir, waits: () => graph ??= projectWaits(nodes, plans.state), statuses: allowedStatuses(projectDir), nodes, gates: loadGates(projectDir), today: isoDay(new Date()),
    playbooks: new Set(loadPlaybooks(projectDir).map(({ name }) => name)), plans, readOnlyBoard };
}

const LEDGER_INDEX = "INDEX.md";

export function runDoctor(spec: SpecFolder, context: DoctorContext): Issue[] {
  const graph = graphIssues(context.nodes, spec.name, join(spec.dir, "CLAUDE.md"));
  const state = context.plans.state(spec);
  const edges = phaseEdgeIssues(state, context.nodes);
  const schedule = [
    ...specOverdueIssues(join(spec.dir, "CLAUDE.md"), context.nodes.get(spec.name), context.today),
    ...phaseScheduleIssues(state, context.today),
  ];
  const tasks = [...taskPhaseIssues(state, undefined, context.waits?.()), ...phaseGateIssues(state), ...phasePlaybookIssues(state, context.playbooks)];
  const prOpeningFile = join(spec.dir, "pr-opening.md");
  const gates = gateIssues(prOpeningFile, readTextIfExists(prOpeningFile) ?? "", context.gates);
  return [...metaIssues(spec, context), ...graph, ...ledgerIssues(spec, context.projectDir), ...planIssues(spec, context), ...edges, ...schedule, ...tasks, ...gates];
}

function planIssues(spec: SpecFolder, { plans, readOnlyBoard }: DoctorContext): Issue[] {
  const view = recordViewOf(plans.record);
  if (!view || !plans.isJoined(spec.name)) return progressIssues(spec);
  return joinedSpecIssues(spec, view, readOnlyBoard);
}

function metaIssues(spec: SpecFolder, context: DoctorContext): Issue[] {
  const file = join(spec.dir, "CLAUDE.md");
  const text = readTextIfExists(file);
  return text === undefined ? [] : [...checkSpecMeta(file, text, context.statuses), ...requestedIssues(context.projectDir, spec, text, context.plans)];
}

function ledgerIssues(spec: SpecFolder, projectDir: string): Issue[] {
  const ledgerDir = join(spec.dir, "ledger");
  const entries = markdownFilesIn(ledgerDir).filter((name) => name !== LEDGER_INDEX);
  const texts = new Map(entries.map((name) => [name, readTextIfExists(join(ledgerDir, name)) ?? ""]));
  const entryExists = (name: string) => existsSync(join(ledgerDir, name));
  const entryIssues = [...texts].flatMap(([name, text]) => checkLedgerEntry(join(ledgerDir, name), text, entryExists));

  const indexFile = join(ledgerDir, LEDGER_INDEX);
  const indexText = readTextIfExists(indexFile);
  if (indexText === undefined) return entryIssues;
  const successors = new Map([...texts].map(([name, text]) => [name, liveSuccessor(text)]));
  return [
    ...entryIssues,
    ...checkLedgerIndex(indexFile, indexText, entries, (path) => existsSync(join(projectDir, path))),
    ...checkSupersededRows(indexFile, indexText, successors),
  ];
}

function progressIssues(spec: SpecFolder): Issue[] {
  const progressFile = join(spec.dir, "progress.md");
  const progress = readTextIfExists(progressFile) ?? "";
  const phases = parsePhaseLines(progress);
  const phaseIssues = [
    ...checkPhases(progressFile, phases, (pointer) => readTextIfExists(join(spec.dir, pointer))),
    ...checkIndentedPhaseLines(progressFile, progress),
  ];

  const everyPhaseDone = phases.length > 0 && phases.every((phase) => phase.done);
  const inFlightIssues = inFlightFilesIn(spec.dir).flatMap((pathInSpec) => {
    const file = join(spec.dir, pathInSpec);
    return checkInFlight(file, readTextIfExists(file) ?? "", everyPhaseDone);
  });
  return [...phaseIssues, ...inFlightIssues];
}
