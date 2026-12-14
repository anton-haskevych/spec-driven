import { isDeepStrictEqual } from "node:util";
import { isPrGroup } from "../claims/pr-claim";
import { isPhaseId, normalizePhaseHint } from "../context/request";
import { parseFrontmatter, type FrontmatterData } from "../core/frontmatter";
import { inspectIndex } from "../core/ledger-index";
import { outlineMarkdown } from "../core/markdown";
import { parsePhaseTitle } from "../core/phase-title";
import { indentedPhaseLines, parsePhaseLines } from "../core/progress";
import { specStateFrom, type PhaseState, type SpecState } from "../core/spec-state";
import { gateIssues } from "../doctor/gates";
import { checkLedgerEntry, checkLedgerIndex, checkSupersededRows, liveSuccessor } from "../doctor/ledger";
import { phaseEdgeIssues } from "../doctor/phase-edges";
import { checkSpecMeta } from "../doctor/spec-meta";
import { linkIssues } from "../graph/checks";
import type { SpecNode } from "../graph/nodes";
import { specFieldsFrom } from "../graph/spec-fields";
import { specLayout } from "../pr/groups";
import { hasBoardBanner } from "./banner";
import { entryTasks } from "./entry-tasks";

type Files = ReadonlyMap<string, string>;

export function creationPhase(path: string) {
  return /^phases\/[\w-][\w.-]*(?:\.md|\/plan\.md)$/.test(path);
}

export function preservesDecisions(prep: FrontmatterData, plan: FrontmatterData) {
  return ["related", "needs", "needs-deployed", "same-files-as", "part-of", "supersedes",
    "priority", "due", "owner", "focus", "ship"].every(key => !(key in prep) || isDeepStrictEqual(plan[key], prep[key]));
}

export function validPlanHeader(text: string, status: string, valuesFor: (field: string) => readonly string[]) {
  const plan = parseFrontmatter(text);
  if (plan.kind !== "ok" || plan.data.status !== status || !plan.body.trim()) return false;
  if (checkSpecMeta("CLAUDE.md", text, [status]).length) return false;
  return ["area", "domain", "scope"].every(field => {
    const allowed = valuesFor(field);
    const raw = plan.data[field];
    const values = Array.isArray(raw) ? raw : [raw];
    return values.length > 0 && values.every(value =>
      typeof value === "string" && !!value.trim() && (!allowed.length || allowed.includes(value)));
  });
}

function validPhase(phase: PhaseState) {
  if (!phase.entry || phase.done || !phase.name || phase.schedule.problems.length
    || !isPhaseId(phase.id) || normalizePhaseHint(phase.id) !== phase.id) return false;
  const parsed = parseFrontmatter(phase.entry);
  if (parsed.kind !== "ok") return false;
  const { code, gate, pr, needs } = parsed.data;
  if (!Array.isArray(needs) || (code !== undefined && typeof code !== "boolean")) return false;
  if (pr !== undefined && (!phase.code || !phase.edges.pr || !isPrGroup(phase.edges.pr))) return false;
  const intact = (raw: unknown, refs: string[]) => raw === undefined || (Array.isArray(raw) && raw.length === refs.length);
  if (!intact(needs, phase.edges.needs) || !intact(parsed.data["needs-deployed"], phase.edges.needsDeployed)
    || !intact(parsed.data["same-files-as"], phase.edges.sameFilesAs)) return false;
  const tasks = entryTasks(phase.entry);
  return gate === phase.gate && Boolean(gate) === tasks.some(task => task.gate)
    && tasks.length > 0 && phase.summary?.deliverables.unchecked === tasks.length
    && tasks.every(task => !task.done && !!task.text.trim());
}

function validProgress(files: Files, state: SpecState) {
  const progress = files.get("progress.md") ?? "";
  if (hasBoardBanner(progress) || indentedPhaseLines(progress).length) return false;
  const pointers = new Set([...files.keys()].filter(creationPhase));
  const ids = new Set<string>();
  const lines = parsePhaseLines(progress);
  if (lines.some(line => !parsePhaseTitle(line.title, "").id)) return false;
  for (const phase of state.phases) {
    const key = phase.id.toLowerCase();
    if (ids.has(key) || !pointers.delete(phase.pointer) || !validPhase(phase)) return false;
    ids.add(key);
  }
  return ids.size > 0 && !pointers.size;
}

function validLedger(files: Files) {
  const path = "ledger/INDEX.md";
  const index = files.get(path);
  if (!index || !/^# Ledger Index\b/m.test(index) || inspectIndex(index).unparsed) return false;
  const entries = new Map([...files].filter(([key]) => key.startsWith("ledger/") && key !== path)
    .map(([key, text]) => [key.slice("ledger/".length), text]));
  if (checkLedgerIndex(path, index, [...entries.keys()]).length) return false;
  const successors = new Map<string, string | undefined>();
  for (const [name, text] of entries) {
    if (checkLedgerEntry(name, text, entry => entries.has(entry)).length) return false;
    successors.set(name, liveSuccessor(text));
  }
  return !checkSupersededRows(path, index, successors).length;
}

function validGroups(files: Files, state: SpecState, gates?: ReadonlyMap<string, string[]>) {
  const layout = specLayout(state);
  const names = [...layout.groups.keys()].map(name => name.toLowerCase());
  if (layout.ungrouped.length || names.length !== new Set(names).size) return false;
  const checks = files.get("pr-opening.md");
  if (!checks) return !names.length;
  const tasks = outlineMarkdown(checks).tasks;
  return tasks.length > 0 && tasks.every(task => !task.checked) && !gateIssues("pr-opening.md", checks, gates).length;
}

export function validFilePlan(name: string, files: Files, existing: ReadonlyMap<string, SpecNode>, gates?: ReadonlyMap<string, string[]>) {
  if (!["CLAUDE.md", "design.md", "technical.md", "code-map.md"].every(path => files.has(path))) return false;
  const spec = { name, dir: "docs/specs/" + name };
  const state = specStateFrom(spec, path => files.get(path));
  if (!validProgress(files, state) || !validGroups(files, state, gates) || !validLedger(files)) return false;
  const nodes = new Map(existing);
  nodes.set(name, { spec, phases: state.phases, codeMapPaths: [], ...specFieldsFrom(files.get("CLAUDE.md")!) });
  return !phaseEdgeIssues(state, nodes).length && !linkIssues(nodes, name, "CLAUDE.md").some(issue => issue.severity === "error");
}
