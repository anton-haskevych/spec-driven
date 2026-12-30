import type { AnySpec } from "../core/spec-docs";
import { normalizedRef, parseRef } from "../core/phase-ref";
import type { PlanSource } from "../plan/read-plans";
import { hasFinishedStatus, markRequiredChecks, nodesFromSpecs, type SpecNode } from "./nodes";
import { specFieldsFrom } from "./spec-fields";
import { docsOf } from "../core/spec-docs";
import type { RelationType } from "./relations";

export type SpecNodes = Map<string, SpecNode<AnySpec>>;

// The specs there are, of which only a few are opened.
export interface SpecIndex {
  names: ReadonlySet<string>;
  open(names: readonly string[]): AnySpec[];
  // Who declares a relation to one of these or waits for it. One too many costs a read, one too few a wrong answer.
  pointingAt(names: readonly string[]): string[];
  // Whose code map lists one of these paths.
  sharing(paths: readonly string[]): string[];
}

type Plans = Pick<PlanSource, "marks" | "fields" | "schedule" | "state">;

// Cycles and the order of releases follow these without end.
const CHAINED: ReadonlySet<RelationType> = new Set(["needs", "part-of"]);

// The named specs with every spec that an answer about them reads. For such an answer it is as good as all specs.
export function specsAround(names: readonly string[], index: SpecIndex, plans: Plans): SpecNodes {
  const nodes: SpecNodes = new Map();
  const load = (wanted: Iterable<string>) => {
    const fresh = [...new Set(wanted)].filter(name => !nodes.has(name) && index.names.has(name));
    const opened = [...nodesFromSpecs(index.open(fresh), plans)];
    for (const [name, node] of opened) nodes.set(name, node);
    return opened.map(([, node]) => node);
  };

  const asked = load(names);
  for (let next = asked; next.length;) next = load(next.flatMap(node => chained(node, index.names)));
  load(asked.flatMap(node => [...node.relations.map(({ target }) => target), ...sharedFileRefs(node, index.names, plans)]));
  load(index.pointingAt(asked.map(({ spec }) => spec.name)));
  // A spec that ended shares files with nobody. Only its status can say so here: a check that somebody waits for keeps it open.
  const paths = asked.filter(node => !hasFinishedStatus(node)).flatMap(node => node.codeMapPaths);
  const sharers = index.sharing([...new Set(paths)]).filter(name => !nodes.has(name));
  load(index.open(sharers).filter(spec => !endedByStatus(spec, plans)).map(({ name }) => name));
  // Last, because whether any of them is finished can hang on a check that somebody waits for.
  loadCheckWaiters(nodes, index, load);
  markRequiredChecks(nodes);
  return nodes;
}

export function loadCheckWaiters(nodes: SpecNodes, index: SpecIndex, load: (names: string[]) => unknown): void {
  const checks = [...nodes.values()].filter(node => node.phases.some(({ work }) => work === "check"));
  if (checks.length) load(index.pointingAt(checks.map(({ spec }) => spec.name)));
}

export function endedByStatus(spec: AnySpec, { fields }: Pick<Plans, "fields">): boolean {
  return hasFinishedStatus(specFieldsFrom(docsOf(spec).read("CLAUDE.md") ?? "", fields?.(spec.name)));
}

function chained(node: SpecNode<AnySpec>, names: ReadonlySet<string>): string[] {
  return [
    ...node.relations.filter(({ type }) => CHAINED.has(type)).map(({ target }) => target),
    ...node.phases.flatMap(({ waits = [] }) => otherSpecs(waits, names)),
  ];
}

function sharedFileRefs({ spec }: SpecNode<AnySpec>, names: ReadonlySet<string>, { state }: Plans): string[] {
  return state(spec).phases.flatMap(({ edges }) => otherSpecs(edges.sameFilesAs, names));
}

// A bare word is a spec when there is one by that name, else a phase of its own.
export function otherSpecs(refs: readonly string[], names: ReadonlySet<string>): string[] {
  return refs.flatMap(raw => {
    const ref = normalizedRef(raw);
    return ref.includes("#") || names.has(ref) ? [parseRef(ref).target] : [];
  });
}
