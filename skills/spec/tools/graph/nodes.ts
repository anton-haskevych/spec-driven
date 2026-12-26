import type { WorkKind } from "../core/work-kind";
import { parsePhaseTitle } from "../core/phase-title";
import { parsePhaseLines } from "../core/progress";
import { docsOf, type AnySpec } from "../core/spec-docs";
import { listSpecs, type Spec, type SpecFolder } from "../core/spec-folders";
import type { SpecMeta } from "../core/spec-meta";
import type { CardSchedule } from "../cards/spec-card";
import type { SpecBranch } from "../plan/docs/spec-doc";
import type { Relation } from "./relations";
import { specFieldsFrom, type RecordFields } from "./spec-fields";

export interface PhaseMark {
  work?: WorkKind;
  waits?: string[];
  required?: boolean;
  incomplete?: boolean;
  retired?: true;
  id: string;
  done: boolean;
  deployed: boolean;
  merged?: boolean;
  unfinished?: boolean;
  unshipped?: boolean;
  openAfterDeploy?: boolean;
}

export interface SpecNode<S extends Spec = Spec> {
  spec: S;
  status?: string;
  phases: PhaseMark[];
  codeMapPaths: string[];
  relations: Relation[];
  meta: SpecMeta;
  // The first H1 of CLAUDE.md.
  title?: string;
  // Spec-branch mode's crew state, from the record only.
  specBranch?: SpecBranch;
}

const CODE_MAP_PATH = /^\s*\|\s*`([^`]+)`/;

// A joined spec's done and deployed marks come from the record; its progress.md is frozen.
export type MarksSource = (spec: string) => PhaseMark[] | undefined;

// An upgraded spec's four fields come from the record; one not yet upgraded still reads its CLAUDE.md.
export type FieldsSource = (spec: string) => RecordFields | undefined;

// A spec's priority and due date from the cards that cover it; undefined leaves CLAUDE.md's.
export type ScheduleSource = (spec: string) => CardSchedule | undefined;

export interface JoinedReads {
  marks: MarksSource;
  fields?: FieldsSource;
  schedule?: ScheduleSource;
}

const FILES_ONLY: JoinedReads = { marks: () => undefined };

export function loadNodes(projectDir: string, joined: JoinedReads = FILES_ONLY): Map<string, SpecNode<SpecFolder>> {
  return nodesFromSpecs(listSpecs(projectDir), joined);
}

export function nodesFromSpecs<S extends AnySpec>(specs: readonly S[], joined: JoinedReads): Map<string, SpecNode<S>> {
  const nodes = new Map<string, SpecNode<S>>();
  for (const spec of specs) {
    if (!nodes.has(spec.name)) nodes.set(spec.name, loadNode(spec, joined));
  }
  return nodes;
}

function loadNode<S extends AnySpec>(spec: S, { marks, fields, schedule }: JoinedReads): SpecNode<S> {
  const { read } = docsOf(spec);
  const { status, meta: fileMeta, relations, title, specBranch } = specFieldsFrom(read("CLAUDE.md") ?? "", fields?.(spec.name));
  const fromCards = schedule?.(spec.name);
  const meta = fromCards ? { ...withoutSchedule(fileMeta), ...fromCards } : fileMeta;
  return {
    spec,
    ...(status ? { status } : {}),
    phases: marks(spec.name) ?? progressMarks(read("progress.md") ?? ""),
    codeMapPaths: codeMapPaths(read("code-map.md") ?? ""),
    relations,
    meta,
    ...(title ? { title } : {}),
    ...(specBranch ? { specBranch } : {}),
  };
}

function withoutSchedule({ priority: _priority, due: _due, ...rest }: SpecMeta): SpecMeta {
  return rest;
}

function progressMarks(progress: string): PhaseMark[] {
  return parsePhaseLines(progress).map((line, index) => ({
    id: parsePhaseTitle(line.title, String(index + 1)).id,
    done: line.done,
    deployed: line.deployed,
  }));
}

function codeMapPaths(codeMap: string): string[] {
  return codeMap.split("\n").flatMap((line) => {
    const path = CODE_MAP_PATH.exec(line)?.[1];
    return path && path.includes("/") ? [path] : [];
  });
}

export function hasFinishedStatus(node: Pick<SpecNode, "status">): boolean {
  return node.status === "done" || node.status === "good-enough" || node.status === "abandoned";
}

export function isFinished(node: SpecNode): boolean {
  if (hasFinishedStatus(node)) return true;
  return node.phases.length > 0 && node.phases.every((phase) => phase.done && !phase.unfinished && !phase.incomplete);
}
