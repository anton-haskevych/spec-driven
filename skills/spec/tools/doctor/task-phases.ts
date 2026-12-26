import { fileWaits, unusedChecks, waitIssues, type WaitGraph } from "../ready/work-waits";
import { join } from "node:path";
import { hasEvidence, tickedItemText } from "../core/checkbox";
import { parseFrontmatter } from "../core/frontmatter";
import type { PhaseState, SpecState } from "../core/spec-state";
import { waitsForRelease } from "../plan/docs/release-checks";
import { error, warning, type Issue } from "./issue";
import type { SpecFolder } from "../core/spec-folders";

const SELF_CHECK = /\b(verif\w*|qa|manual test\w*|smoke test\w*|open (a )?pr|pull request)\b/i;

export function taskPhaseIssues(state: SpecState<SpecFolder>, onlyPointer?: string, outside?: WaitGraph): Issue[] {
  const { name, dir } = state.spec;
  const graph = new Map(outside).set(name, fileWaits(state));
  const warnings = [...waitIssues(graph, name), ...unusedChecks(graph, name)].flatMap(({ id, problem }) => {
    const phase = state.phases.find(p => p.id === id);
    return phase && (!onlyPointer || phase.pointer === onlyPointer) ? [warning(join(dir, phase.pointer), problem)] : [];
  });
  return [...taskContentIssues(state, onlyPointer), ...warnings];
}

export function taskContentIssues(state: SpecState<SpecFolder>, onlyPointer?: string): Issue[] {
  return state.phases
    .filter((phase) => !onlyPointer || phase.pointer === onlyPointer)
    .flatMap((phase) => checkPhase(join(state.spec.dir, phase.pointer), phase));
}

function checkPhase(file: string, phase: PhaseState): Issue[] {
  const parsed = parseFrontmatter(phase.entry ?? "");
  const rawCode = parsed.kind === "ok" ? parsed.data.code : undefined;
  if (rawCode !== undefined && typeof rawCode !== "boolean") {
    return [error(file, `code must be true or false, not "${String(rawCode)}"`)];
  }
  if (phase.code) return [];

  const issues: Issue[] = [];
  if (!phase.work && SELF_CHECK.test(phase.name) && !waitsForRelease(phase.edges)) {
    issues.push(warning(file, `task phase "${phase.name}" looks like checking our own work; that belongs in pr-opening.md, not a phase. A check that only the release makes possible waits for it: needs-merged or needs-deployed`));
  }
  if (phase.edges.pr) {
    issues.push(warning(file, `task phase has pr: ${phase.edges.pr}, but task phases open no PR; drop the field`));
  }
  const body = parsed.kind === "invalid" ? "" : parsed.body;
  return [...issues, ...unevidencedItems(body).map((item) => warning(file, `ticked "${item}" without evidence; add a link, date or file after it`))];
}

function unevidencedItems(body: string): string[] {
  return body.split("\n").flatMap((line) => {
    const item = tickedItemText(line);
    return item && !hasEvidence(item) ? [item] : [];
  });
}
