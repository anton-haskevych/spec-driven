import { boardMe, loadRuntimeBoardInputs } from "../board/load";
import { LANES } from "../board/render";
import { buildRuntimeBoard } from "../board/runtime-board";
import { contextCommand } from "../context/request";
import { exactPhase } from "../context/select-phase";
import { gitAt } from "../core/git";
import { statusEvidence } from "../context/release-lines";
import { renderStatusTable } from "../context/status-table";
import type { Env } from "../core/env";
import type { Seamed } from "../core/git-seams";
import { localGit } from "../core/local-git";
import type { Result } from "../core/result";
import type { AsyncRunner, Runner } from "../core/run";
import { isoDay } from "../core/schedule";
import { resolveSpec } from "../core/spec-folders";
import { planProblem, planWarnings } from "../plan/progress";
import { readLocalPlans } from "../plan/read-plans";
import { CLAUDE_CODE_SOURCE, ownSession } from "../sessions/own";
import { boardOutput, parseBoardArgs, type BoardArgs } from "./board";
import { withBoardLines } from "./context";
import { checkedTable, listRoute } from "./list";
import { namedStatus, type NamedStatus } from "./named-status";
import { localResolutionLines } from "./resolve-docs";

export interface LocalReader extends Seamed {
  runner: Runner;
  asyncRunner: AsyncRunner;
  env: Env;
  now: () => Date;
}

// `status` and `list` with --local read this checkout and write nothing. Everything else is an ordinary command.
export async function localProgressOr(cwd: string, argv: readonly string[], ordinary: () => Promise<string>, deps: LocalReader): Promise<string> {
  const asked = askedOf(argv);
  if (!asked?.args.includes("--local")) return ordinary();
  const result = asked.mode === "status" ? localStatus(cwd, asked.args, deps) : await localList(cwd, asked.args, deps);
  if (!result.ok) throw Error("Local progress unavailable: " + result.reason);
  return result.value;
}

function askedOf(argv: readonly string[]) {
  if (argv[0] !== "context") return undefined;
  const { mode, args } = contextCommand(argv.slice(1));
  const [first, second, ...rest] = args;
  if (mode === "list" && first === "in" && second === "flight") return { mode, args: ["flight", ...rest] };
  if (mode === "list" && first === "needs" && second === "you") return { mode, args: ["you", ...rest] };
  return mode === "status" || mode === "list" ? { mode, args } : undefined;
}

function localStatus(cwd: string, args: readonly string[], deps: LocalReader): Result<string> {
  const request = namedStatus(args, "--local");
  return request.ok ? statusHere(cwd, request.value, deps) : request;
}

function statusHere(cwd: string, { spec: name, phase: id }: NamedStatus, deps: LocalReader): Result<string> {
  const spec = resolveSpec(cwd, name);
  if (typeof spec === "string") return { ok: false, reason: spec };
  const runner = localGit(deps.runner);
  const plans = readLocalPlans(cwd, { ...deps, runner }, deps.now());
  const problem = planProblem(plans, [spec]);
  if (problem) return { ok: false, reason: problem };
  const state = plans.state(spec);
  const phase = id === undefined ? undefined : exactPhase(state.phases, id);
  if (id !== undefined && !phase) return { ok: false, reason: "requested phase missing or ambiguous" };
  const lines = [renderStatusTable(state, statusEvidence(plans, name, gitAt(cwd, runner))), ...(phase ? localResolutionLines(cwd, spec, phase.id, runner) : []),
    ...(plans.isJoined(spec.name) ? [] : planWarnings(cwd, plans))];
  const body = withBoardLines(plans, spec, lines.join("\n\n"), { env: deps.env, now: deps.now, readOnly: true, table: true }, { dir: cwd, runner });
  return { ok: true, value: `<spec-pack spec="${spec.name}" mode="status">\n${body}\n</spec-pack>` };
}

async function localList(cwd: string, args: readonly string[], deps: LocalReader): Promise<Result<string>> {
  const words = args.filter((word) => word !== "--local");
  if (!words.length) return boardOrTable(cwd, deps);
  if (!LANES.some((lane) => words[0] === lane) && !words.some((word) => /^--(who|for|keep)(=|$)/.test(word))) {
    const route = listRoute(args);
    if (typeof route === "string") return { ok: false, reason: route };
    if (route.kind === "table") return localTable(cwd, route.args, deps);
  }
  const parsed = parseBoardArgs(args, true);
  return typeof parsed === "string" ? { ok: false, reason: parsed } : localBoard(cwd, parsed, deps);
}

async function boardOrTable(cwd: string, deps: LocalReader): Promise<Result<string>> {
  const board = await localBoard(cwd, { local: true, json: false }, deps);
  if (board.ok) return board;
  const table = localTable(cwd, [], deps);
  return table.ok ? { ok: true, value: table.value + "\n\nBoard unavailable: " + board.reason } : table;
}

async function localBoard(cwd: string, args: BoardArgs, { runner, asyncRunner, env, now }: LocalReader): Promise<Result<string>> {
  const inputs = await loadRuntimeBoardInputs(cwd, args, { runner, asyncRunner, legacySource: CLAUDE_CODE_SOURCE, readers: [] }, now());
  if (!inputs.ok) return inputs;
  const board = buildRuntimeBoard(inputs.value, now(), boardMe(cwd, runner), ownSession(env), args.who);
  return { ok: true, value: boardOutput({ ok: true, value: board }, args, true) };
}

function localTable(cwd: string, args: string[], deps: LocalReader): Result<string> {
  return checkedTable(cwd, args, isoDay(deps.now()), readLocalPlans(cwd, { ...deps, runner: localGit(deps.runner) }, deps.now()), deps.runner);
}
