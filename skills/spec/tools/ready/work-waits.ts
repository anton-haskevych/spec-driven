import { prerequisites, type Prerequisite } from "../core/phase-edges";
import { normalizedRef, parseRef, phasesInRef } from "../core/phase-ref";
import { builds, needsReason } from "../core/work-kind";
import type { PhaseDoc } from "../plan/docs/phase-doc";
import type { SpecState } from "../core/spec-state";

type WorkPhase = Pick<PhaseDoc, "id" | "work" | "code" | "why" | "needs" | "needsMerged" | "needsDeployed" | "sameFilesAs" | "retired">;
export type WaitGraph = Map<string, readonly WorkPhase[]>;

export function fileWaits(state: SpecState): WorkPhase[] {
  return state.phases.map(({ id, code, work, why, edges }) => ({ id, code, work, why, ...edges }));
}

export function waitTargets(graph: WaitGraph, owner: string, raw: string) {
  const ref = normalizedRef(raw);
  const { target, phases } = ref.includes("#") || graph.has(ref) ? parseRef(ref) : { target: owner, phases: ref };
  const all = graph.get(target) ?? [];
  const ids = phases && phasesInRef(phases, all.map(p => p.id));
  const matches = all.filter(p => ids ? ids.includes(p.id) : !p.retired);
  return { target, matches: matches.some(p => p.retired) ? [] : matches };
}

function mismatch(phase: WorkPhase, { ref, until }: Prerequisite, other: WorkPhase) {
  const kind = other.work ?? "no code";
  if (until !== "completed" && !other.code)
    return `phase ${phase.id} waits for a release of ${ref} (${kind}): use needs for this work or name the code that ships`;
  if (builds(phase) && needsReason(other.work) && !phase.why?.[normalizedRef(ref)]?.trim()) {
    const builder = phase.code ? "code" : "design";
    return `phase ${phase.id} waits for ${ref} (${kind}): say what the ${builder} takes from it in why, or drop the wait`;
  }
}

export function waitIssues(graph: WaitGraph, name: string) {
  const issues: { id: string; problem: string; key: string }[] = [];
  for (const phase of graph.get(name) ?? []) {
    if (phase.retired) continue;
    const waits = prerequisites(phase);
    const report = (problem: string, edge: unknown) => {
      const key = JSON.stringify([phase.id, phase.work, phase.code, edge, problem]);
      issues.push({ id: phase.id, problem, key });
    };
    for (const wait of waits) {
      const { matches } = waitTargets(graph, name, wait.ref);
      if (!matches.length && !/^\d[^#]*$/.test(wait.ref)) report(`phase ${phase.id}: unresolved wait on ${wait.ref}`, wait);
      for (const other of matches) {
        const problem = mismatch(phase, wait, other);
        if (problem) report(problem, [wait, other.id]);
      }
    }
    for (const key of Object.keys(phase.why ?? {})) {
      if (!waits.some(w => normalizedRef(w.ref) === key)) report(`phase ${phase.id}: why names no wait on ${key}`, key);
    }
  }
  return issues;
}

export function changedWaits(before: WaitGraph, edits: WaitGraph): string[] {
  const after = new Map([...before, ...edits]);
  const problems = new Set<string>();
  for (const [name, phases] of after) {
    if (!edits.has(name) && !phases.some(p => prerequisites(p).some(w => edits.has(parseRef(w.ref).target)))) continue;
    const was = new Set(waitIssues(before, name).map(issue => issue.key));
    for (const { key, problem } of waitIssues(after, name)) {
      if (!was.has(key)) problems.add(edits.has(name) ? problem : name + " " + problem);
    }
  }
  return [...problems];
}

export function unusedChecks(graph: WaitGraph, name: string) {
  const checks = new Set(graph.get(name)?.filter(p => p.work === "check" && !p.retired).map(p => p.id));
  if (!checks.size) return [];
  for (const [owner, phases] of graph) {
    for (const phase of phases) {
      if (phase.retired) continue;
      for (const { ref } of prerequisites(phase)) {
        const { target, matches } = waitTargets(graph, owner, ref);
        if (target !== name) continue;
        for (const match of matches) if (name !== owner || match.id !== phase.id) checks.delete(match.id);
      }
    }
  }
  return [...checks].map(id => ({ id, problem: `phase ${id} is a check whose answer changes nothing here: drop it, or let the phase it decides wait for it. An analysis that the user asked for is work: design` }));
}

export function draftWaitProblems(graph: WaitGraph, name: string, phases: readonly WorkPhase[]) {
  const checks = unusedChecks(new Map(graph).set(name, phases), name);
  return [...changedWaits(graph, new Map([[name, phases]])), ...checks.map(c => c.problem)];
}
