import { join } from "node:path";
import { boardMe, loadRuntimeBoardInputs, type RuntimeBoardInputs, type RuntimeBoardRunners } from "../board/load";
import type { Board } from "../board/model";
import { LANES } from "../board/render";
import { isPhaseId, normalizePhaseHint, parseContextRequest } from "../context/request";
import { isoDay } from "../core/schedule";
import { readTextIfExists } from "../core/files";
import { listSpecs, type SpecFolder } from "../core/spec-folders";
import { SPEC_NAME } from "../launch/title";
import { hasBoardBanner } from "../plan/banner";
import type { Result } from "../core/result";
import { readLocalPlans, readPlansAt, type PlanSource } from "../plan/read-plans";
import { specDocPath } from "../plan/kinds";
import { completePlan } from "../plan/state-source";
import { RECORD_LAYOUT } from "../record/layout";
import { loadSettings } from "../playbook/settings";
import type { SessionRef } from "../runtime/sessions";
import { boardOutput, parseBoardArgs, type BoardArgs } from "./board";
import { boardCards, listRoute, portfolioTable } from "./list";
import { observeSpec, type NamedObservation } from "./observe-spec";

export type ProjectObservation = NamedObservation | { kind: "board"; args: BoardArgs } | { kind: "table"; args: string[]; local: boolean };
type PublishedStatus = { kind: "published-status"; spec: string; phase?: string };

export type RuntimeBoardBuilder = (inputs: RuntimeBoardInputs, now: Date, me?: string, own?: SessionRef, who?: string) => Board;
export interface ObservationDeps extends RuntimeBoardRunners {
  own: SessionRef;
  now: Date;
  buildRuntimeBoard?: RuntimeBoardBuilder;
}

export function observationRequest(command: readonly string[]): Result<ProjectObservation | PublishedStatus> {
  const [kind, ...args] = command;
  if (args.includes("--") || args.some((arg) => !arg.trim())) return { ok: false, reason: "invalid observation arguments" };
  const local = args.includes("--local");
  const published = args.includes("--published");
  if (published && (kind !== "status" || local)) return { ok: false, reason: "--published requires non-local named status" };
  if (kind === "status" || kind === "context") {
    const target = args.filter((word) => word !== "--local" && word !== "--published");
    const { name, hint } = parseContextRequest(["status", ...target], () => true);
    if (!name || name.startsWith("-") || (published && !SPEC_NAME.test(name)) || (hint && !isPhaseId(hint)) || args.length > target.length + 1) {
      if (published) return { ok: false, reason: "published status requires status <spec> [phase] --published" };
      return { ok: false, reason: `observation requires ${kind} <spec> [phase] [--local]` };
    }
    const phase = hint && normalizePhaseHint(hint);
    return { ok: true, value: published ? { kind: "published-status", spec: name, phase } : { kind, name, phase, local } };
  }
  if (kind !== "board" && kind !== "list") return { ok: false, reason: "observation supports only named status, context, list and board" };
  if (kind === "list" && !LANES.some((lane) => args[0] === lane) && !args.some((arg) => /^--(who|for|keep)(=|$)/.test(arg))) {
    const route = listRoute(args);
    if (typeof route === "string") return { ok: false, reason: route };
    if (route.kind === "table") return { ok: true, value: { ...route, local } };
  }
  const parsed = parseBoardArgs(args, true);
  return typeof parsed === "string" ? { ok: false, reason: parsed } : { ok: true, value: { kind: "board", args: parsed } };
}

export async function observeProject(projectDir: string, request: ProjectObservation, deps: ObservationDeps): Promise<Result<string>> {
  if (request.kind === "board") return observeBoard(projectDir, request.args, deps);
  const plans = (request.local ? readLocalPlans : readPlansAt)(projectDir, deps, deps.now);
  const specs = listSpecs(projectDir);
  const fileStatus = request.kind === "status" && request.local && SPEC_NAME.test(request.name)
    && specs.filter(spec => spec.name === request.name).length === 1
    && !(plans.record.kind === "read" && plans.record.view.version(specDocPath(request.name)))
    ? request.name : undefined;
  const problem = planProblem(plans, specs, fileStatus);
  if (problem) return { ok: false, reason: problem };
  const warnings = planWarnings(projectDir, plans);
  if (request.kind !== "table") return observeSpec(projectDir, request, plans, warnings, deps);
  const table = portfolioTable(projectDir, request.args, isoDay(deps.now), plans, boardCards(projectDir, plans), warnings);
  return { ok: true, value: table };
}

async function observeBoard(projectDir: string, args: BoardArgs, deps: ObservationDeps): Promise<Result<string>> {
  const { buildRuntimeBoard } = deps;
  if (!buildRuntimeBoard) return { ok: false, reason: "qualified board renderer unavailable" };
  if (!args.local && !deps.remote) return { ok: false, reason: "board requires origin claim evidence" };
  if (args.local && deps.runner.run(["git", "symbolic-ref", "--short", "refs/remotes/origin/HEAD"], { cwd: projectDir }).code !== 0) {
    return { ok: false, reason: "local board requires a cached origin/HEAD" };
  }
  const inputs = await loadRuntimeBoardInputs(projectDir, args, deps, deps.now);
  if (!inputs.ok) return inputs;
  const problem = planProblem(inputs.value.plans, [...inputs.value.states.values()].map(({ spec }) => spec));
  if (problem) return { ok: false, reason: problem };
  const board = buildRuntimeBoard(inputs.value, deps.now, boardMe(projectDir, deps.runner), deps.own, args.who);
  return { ok: true, value: boardOutput({ ok: true, value: board }, args, true) };
}

export function planProblem(plans: PlanSource, specs: SpecFolder[], fileStatus?: string): string | undefined {
  const { record } = plans;
  if (record.kind === "newer") return `unsupported board layout ${record.layout}`;
  if (record.kind === "none" && record.problem) return record.problem;
  for (const { name, dir } of specs) {
    if (record.kind === "read" && record.view.version(specDocPath(name))) {
      const plan = plans.joined(name);
      if (plan && plan.spec.layout > RECORD_LAYOUT) return `unsupported board layout ${plan.spec.layout} for ${name}`;
      if (!plan || !completePlan(plan, name)) {
        return `unreadable board plan for ${name}`;
      }
    } else if ((!fileStatus || name === fileStatus) && hasBoardBanner(readTextIfExists(join(dir, "progress.md")) ?? "")) {
      return `board snapshot unavailable for ${name}. Its file plan is frozen.`;
    }
  }
  return undefined;
}

function planWarnings(projectDir: string, { record, pending }: PlanSource): string[] {
  const warnings: string[] = [];
  if (record.kind === "none" && loadSettings(projectDir).board.record) warnings.push("No board snapshot available. Showing file-backed data only.");
  if (record.kind === "read" && !record.live) warnings.push(`Board: cached${record.offline ? " (origin unreachable)" : ""}.`);
  if (pending) warnings.push(`Board: ${pending} pending change(s) not shared yet.`);
  return warnings;
}
