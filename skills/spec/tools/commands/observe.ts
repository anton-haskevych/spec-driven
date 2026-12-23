import { localGit } from "../core/local-git";
import { planProblem } from "../plan/progress";
export { planProblem } from "../plan/progress";
import { boardMe, loadRuntimeBoardInputs, type RuntimeBoardInputs, type RuntimeBoardRunners } from "../board/load";
import type { Board } from "../board/model";
import { LANES } from "../board/render";
import { isPhaseId, normalizePhaseHint, parseContextRequest } from "../context/request";
import { isoDay } from "../core/schedule";
import { listSpecs, resolveSpec, type SpecFolder } from "../core/spec-folders";
import { SPEC_NAME } from "../launch/title";
import type { Result } from "../core/result";
import { readLocalPlans, readPlansAt } from "../plan/read-plans";
import type { SessionRef } from "../runtime/sessions";
import { bringUpToDate } from "../sync/bring-up-to-date";
import { boardOutput, parseBoardArgs, type BoardArgs } from "./board";
import { checkedTable, listRoute } from "./list";
import { observeSpec, type NamedObservation } from "./observe-spec";

export type ProjectObservation = NamedObservation | { kind: "board"; args: BoardArgs } | { kind: "table"; args: string[]; local: boolean };
type PublishedStatus = { kind: "published-status"; spec: string; phase?: string };

export type RuntimeBoardBuilder = (inputs: RuntimeBoardInputs, now: Date, me?: string, own?: SessionRef, who?: string) => Board;
export interface ObservationDeps extends RuntimeBoardRunners {
  own?: SessionRef;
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
  if (kind === "list" && !LANES.some((lane) => args.find(word => word !== "--local") === lane) && !args.some((arg) => /^--(who|for|keep)(=|$)/.test(arg))) {
    const route = listRoute(args);
    if (typeof route === "string") return { ok: false, reason: route };
    if (route.kind === "table") return { ok: true, value: route };
  }
  const parsed = parseBoardArgs(args, true);
  return typeof parsed === "string" ? { ok: false, reason: parsed } : { ok: true, value: { kind: "board", args: parsed } };
}

export async function observeProject(projectDir: string, request: ProjectObservation, deps: ObservationDeps): Promise<Result<string>> {
  const local = request.kind === "board" ? request.args.local : request.local;
  if (!local) await bringUpToDate(projectDir, deps, { writes: false, now: () => deps.now.getTime() });
  if (request.kind === "board") return observeBoard(projectDir, request.args, deps);
  if (request.local && request.kind === "status")
    return localStatus(projectDir, resolveSpec(projectDir, request.name), request.phase, deps);
  if (request.local) deps = { ...deps, runner: localGit(deps.runner) };
  const plans = (request.local ? readLocalPlans : readPlansAt)(projectDir, deps, deps.now);
  if (request.kind === "table") return checkedTable(projectDir, request.args, isoDay(deps.now), plans);
  const problem = planProblem(plans, listSpecs(projectDir));
  if (problem) return { ok: false, reason: problem };
  const spec = resolveSpec(projectDir, request.name);
  return typeof spec === "string" ? { ok: false, reason: spec } : observeSpec(projectDir, request, plans, spec, deps);
}

// A cached default supplies documents only. The record and queue belong to this checkout.
export async function localStatus(
  cwd: string, spec: SpecFolder | string, phase: string | undefined, deps: ObservationDeps, cachedDir?: string,
): Promise<Result<string>> {
  if (typeof spec === "string") return { ok: false, reason: spec };
  const readers = { ...deps, runner: localGit(deps.runner) };
  const plans = readLocalPlans(cwd, readers, deps.now);
  const problem = planProblem(plans, [spec]);
  if (problem) return { ok: false, reason: problem };
  const request = { kind: "status", name: spec.name, phase, local: !cachedDir } as const;
  return observeSpec(cachedDir ?? cwd, request, plans, spec, readers);
}

async function observeBoard(projectDir: string, args: BoardArgs, deps: ObservationDeps): Promise<Result<string>> {
  const { buildRuntimeBoard } = deps;
  if (!buildRuntimeBoard) return { ok: false, reason: "qualified board renderer unavailable" };
  if (!args.local && !deps.remote) return { ok: false, reason: "board requires origin claim evidence" };
  const inputs = await loadRuntimeBoardInputs(projectDir, args, deps, deps.now);
  if (!inputs.ok) return inputs;
  const problem = !args.local && planProblem(inputs.value.plans, [...inputs.value.states.values()].map(({ spec }) => spec));
  if (problem) return { ok: false, reason: problem };
  const board = buildRuntimeBoard(inputs.value, deps.now, boardMe(projectDir, deps.runner), deps.own, args.who);
  return { ok: true, value: boardOutput({ ok: true, value: board }, args, true) };
}

export async function localListWithFallback(dir: string, deps: ObservationDeps): Promise<Result<string>> {
  const board = await observeBoard(dir, { local: true, json: false }, deps);
  if (board.ok) return board;
  const table = await observeProject(dir, { kind: "table", args: [], local: true }, deps);
  return table.ok ? { ok: true, value: table.value + "\n\nBoard unavailable: " + board.reason } : table;
}
