import { isFinished, type SpecNode } from "./nodes";

export interface Overlap {
  other: string;
  shared: string[];
}

const HUB_LIMIT = 5;

export function undeclaredOverlaps(nodes: ReadonlyMap<string, SpecNode>, name: string): Overlap[] {
  return overlapsWith(nodes)(name, (node, other) => !linked(node, other));
}

// Declared relations count here: a related spec in flight still touches the same files.
export function inFlightOverlaps(nodes: ReadonlyMap<string, SpecNode>, name: string, inFlight: ReadonlySet<string>): Overlap[] {
  return overlapsAmong(nodes)(name, inFlight);
}

// For whoever asks about many specs. What all open specs list is counted once.
export function overlapsAmong(nodes: ReadonlyMap<string, SpecNode>): (name: string, inFlight: ReadonlySet<string>) => Overlap[] {
  const overlaps = overlapsWith(nodes);
  return (name, inFlight) => overlaps(name, (_, other) => inFlight.has(other.spec.name));
}

// A path listed by more than HUB_LIMIT open specs (a router, a shared config) says nothing about conflict.
export function sharedPaths(node: SpecNode, other: SpecNode, usage: ReadonlyMap<string, number>): string[] {
  const own = new Set(node.codeMapPaths);
  return other.codeMapPaths.filter((path) => own.has(path) && (usage.get(path) ?? 0) <= HUB_LIMIT);
}

function overlapsWith(nodes: ReadonlyMap<string, SpecNode>) {
  const open = [...nodes.values()].filter((node) => !isFinished(node));
  const usage = pathUsage(open);
  return (name: string, considered: (node: SpecNode, other: SpecNode) => boolean): Overlap[] => {
    const node = nodes.get(name);
    if (!node || isFinished(node)) return [];
    return open.flatMap((other) => {
      if (other.spec.name === name || !considered(node, other)) return [];
      const shared = sharedPaths(node, other, usage);
      return shared.length > 0 ? [{ other: other.spec.name, shared }] : [];
    });
  };
}

export function specsTouching(nodes: ReadonlyMap<string, SpecNode>, paths: readonly string[]): Overlap[] {
  return [...nodes.values()].flatMap((node) => {
    const shared = node.codeMapPaths.filter((path) => paths.some((wanted) => wanted === path || wanted.endsWith(`/${path}`) || path.endsWith(`/${wanted}`)));
    return shared.length > 0 ? [{ other: node.spec.name, shared }] : [];
  });
}

function pathUsage(nodes: readonly SpecNode[]): Map<string, number> {
  const usage = new Map<string, number>();
  for (const node of nodes) {
    for (const path of new Set(node.codeMapPaths)) usage.set(path, (usage.get(path) ?? 0) + 1);
  }
  return usage;
}

function linked(a: SpecNode, b: SpecNode): boolean {
  return a.relations.some((r) => r.target === b.spec.name) || b.relations.some((r) => r.target === a.spec.name);
}
