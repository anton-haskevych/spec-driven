import { withUpkeepNotice } from "../plan/upkeep-notice";
import { gitAt } from "../core/git";
import { recordPortsOf } from "../sync/write-ports";
import { systemRunner, type Runner } from "../core/run";
import type { Result } from "../core/result";
import { localGit } from "../core/local-git";
import { planProblem, planWarnings } from "../plan/progress";
import { relative } from "node:path";
import { loadBacklog, type BacklogItem } from "../backlog/items";
import { displayBoard } from "./display-board";
import { renderBoard } from "../board/render";
import { isOverdue, isoDay } from "../core/schedule";
import type { SpecNodes } from "../graph/around";
import { loadEverySpec } from "../mainline/load-specs";
import { FILES_ONLY, readLocalPlans, readPlansAt } from "../plan/read-plans";
import { supersededBy } from "../graph/lifecycle";
import { FINISHED_STATUSES, matchesItem, matchesSpec, orderBacklog, orderSpecs, STALE_FILTER } from "../portfolio/order";
import { renderPortfolio } from "../portfolio/render";
import { specRow } from "../portfolio/rows";
import { fileEvidence, selectCards } from "../portfolio/cards";
import { loadSettings } from "../playbook/settings";
import { recordViewOf } from "../record/read";
import type { RecordView } from "../record/view";
import type { PlanSource } from "../plan/read-plans";
import { fenced, type BoardDeps } from "./board";

export const LIST_USAGE = "list [table] [all] [filter] [--json] [--local]";

export type ListRoute = { kind: "board"; local: boolean } | { kind: "table"; args: string[]; local: boolean };

const ALL = "all";
const TABLE = "table";
const JSON_FLAG = "--json";
const LOCAL_FLAG = "--local";
const DEFAULT_SPEC_LIMIT = 30;

export async function listCommand(projectDir: string, args: readonly string[], deps: BoardDeps): Promise<string> {
  const today = isoDay(deps.now);
  const route = listRoute(args);
  if (typeof route === "string") return route;
  const report = (body: string) => {
    if (route.local || args.includes(JSON_FLAG)) return body;
    const notices = recordPortsOf(gitAt(projectDir, deps.runner), {})?.changes?.replacements() ?? [];
    return withUpkeepNotice([...notices, body].join("\n"), projectDir, deps);
  };
  if (route.kind === "table") {
    if (route.local) deps = { ...deps, runner: localGit(deps.runner) };
    const plans = (route.local ? readLocalPlans : readPlansAt)(projectDir, deps, deps.now);
    const table = checkedTable(projectDir, route.args, today, plans, deps.runner);
    if (table.ok) return report(table.value);
    return route.args.includes(JSON_FLAG) ? JSON.stringify({ board: null, error: table.reason }) : "Table unavailable: " + table.reason;
  }
  const board = await displayBoard(projectDir, route, deps);
  if (board.ok) return report(fenced(renderBoard(board.value)));
  const plans = readLocalPlans(projectDir, { ...deps, runner: localGit(deps.runner) }, deps.now);
  const table = checkedTable(projectDir, [], today, plans, deps.runner);
  return `${table.ok ? table.value : "Table unavailable: " + table.reason}\n\nboard unavailable: ${board.reason}`;
}

export function checkedTable(dir: string, args: string[], today: string, plans: PlanSource, runner: Runner): Result<string> {
  const nodes = specsToShow(dir, args, today, plans, runner);
  const problem = planProblem(plans, [...nodes.values()].map(({ spec }) => spec));
  if (problem) {
    if (!args.includes(JSON_FLAG) && plans.record.kind !== "read") {
      const filter = tableFilter(args);
      const files = loadBacklog(dir).filter(item => !filter || matchesItem(item, filter));
      if (files.length && !isSpecOnlyFilter(filter)) {
        const table = renderPortfolio({ today, showFinished: false, hiddenFinished: 0, notShown: 0, specs: [], backlog: orderBacklog(files, today) });
        return { ok: true, value: `Table unavailable: ${problem}\nBoard coverage unknown. Showing local files only.\n\n${table}` };
      }
    }
    return { ok: false, reason: problem };
  }
  return { ok: true, value: portfolioTable(dir, args, today, plans, boardCards(dir, plans, runner), planWarnings(dir, plans, runner), runner, nodes) };
}

// With the board off, cards stay files exactly as before, whatever record exists.
export function boardCards(projectDir: string, plans: PlanSource, runner: Runner): RecordView | undefined {
  return loadSettings(projectDir, runner).board.record ? recordViewOf(plans.record) : undefined;
}

export function listRoute(args: readonly string[]): ListRoute | string {
  const flags = args.filter((arg) => arg.startsWith("--"));
  if (flags.some((flag) => flag !== JSON_FLAG && flag !== LOCAL_FLAG)) return `usage: ${LIST_USAGE}`;
  const tableArgs = args.filter((arg) => arg !== LOCAL_FLAG);
  const local = args.includes(LOCAL_FLAG);
  return tableArgs.length === 0 ? { kind: "board", local } : { kind: "table", args: tableArgs, local };
}

// A finished status is a lifecycle filter: `list abandoned` shows abandoned specs without `all`.
const showsFinished = (args: readonly string[]) => args.includes(ALL) || FINISHED_STATUSES.has(tableFilter(args).toLowerCase());

// A finished spec that the table only counts keeps its phases closed.
function specsToShow(projectDir: string, args: readonly string[], today: string, plans: PlanSource, runner: Runner): SpecNodes {
  const filter = tableFilter(args);
  return loadEverySpec(projectDir, plans, runner, (guide) => showsFinished(args) && (!filter || matchesSpec(specRow(guide, projectDir, today), filter))).nodes;
}

export function portfolioTable(projectDir: string, args: readonly string[], today: string, plans: PlanSource = FILES_ONLY, cards?: RecordView, warnings: readonly string[] = [], runner?: Runner,
  nodes = specsToShow(projectDir, args, today, plans, runner ?? systemRunner)): string {
  const filter = tableFilter(args), showFinished = showsFinished(args);
  const rows = [...nodes.values()].map((node) => specRow(node, projectDir, today, supersededBy(nodes, node.spec.name), plans));
  const matching = rows.filter((row) => !filter || matchesSpec(row, filter));
  const specs = orderSpecs(matching.filter((row) => showFinished || !row.finished));
  const files = isSpecOnlyFilter(filter) ? [] : loadBacklog(projectDir);
  const evidence = runner && fileEvidence(gitAt(projectDir, runner), cards, files, projectDir);
  const selected = isSpecOnlyFilter(filter) ? { backlog: [], warnings: [], unranked: [] }
    : selectCards({ projectDir, today, files, evidence, view: cards, filter, expanded: args.includes(JSON_FLAG) || showFinished });
  const { backlog, unranked } = selected;
  const notices = [...warnings, ...selected.warnings];

  if (args.includes(JSON_FLAG)) {
    const items = backlog.map((item) => itemForAgents(item, projectDir, today));
    return JSON.stringify({ today, filter: filter || undefined, specs, backlog: items, ...(notices.length ? { warnings: notices } : {}) }, null, 2);
  }
  const hiddenFinished = matching.length - specs.length;
  const shown = filter || showFinished ? specs : specs.slice(0, DEFAULT_SPEC_LIMIT);
  const table = renderPortfolio({ today, showFinished, hiddenFinished, notShown: specs.length - shown.length, specs: shown, backlog, unranked: unranked.length });
  return [table, ...notices].join("\n");
}

// Cards have no lifecycle: a lifecycle filter lists specs only.
function isSpecOnlyFilter(filter: string): boolean {
  const wanted = filter.toLowerCase();
  return wanted === STALE_FILTER || FINISHED_STATUSES.has(wanted);
}

function tableFilter(args: readonly string[]) {
  return args.filter((arg) => arg !== ALL && arg !== JSON_FLAG && arg !== TABLE).join(" ").trim();
}

function itemForAgents(item: BacklogItem, projectDir: string, today: string) {
  const { version: _version, importProblem: _problem, ...fields } = item;
  return { ...fields, file: item.card ? "" : relative(projectDir, item.file), overdue: isOverdue(item.due, today) };
}
