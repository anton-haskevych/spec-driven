import { OLDER_PLUGIN } from "../../record/layout";
import { isUnranked, pileLine } from "../../cards/ranking";
import { isoDay } from "../../core/schedule";
import { gitAt } from "../../core/git";
import { isGoodToShow } from "../../record/read";
import { recordPortsOf } from "../../sync/write-ports";
import { openCoverWork } from "../../cards/coverage";
import { cardProblems } from "../../cards/check";
import { newPlansIn } from "../../plan/saved-new-plan";
import { cardDocPath } from "../../cards/paths";
import { readTags } from "../../cards/tags";
import { loadEverySpec } from "../../mainline/load-specs";
import { cardLine, cardRows, cardsSummary, groupByTag } from "../../cards/list";
import type { PhaseDeps } from "../../plan/phase-writer";
import { readPlansAt } from "../../plan/read-plans";
import { recordViewOf } from "../../record/read";
import { parseFlags } from "../../phases/args";

const NO_RECORD = "card: no board record here; with the board off, cards are files in docs/specs/_backlog/";

export function listCards(projectDir: string, args: readonly string[], deps: PhaseDeps, usage: string): string {
  const parsed = parseFlags(args, { all: { type: "boolean" }, unranked: { type: "boolean" }, tag: { type: "string" }, json: { type: "boolean" } });
  if (!parsed || parsed.positionals.length > 0) return `usage: ${usage}`;
  const now = deps.now();
  const plans = readPlansAt(projectDir, deps, now);
  if (plans.record.kind === "newer") return `card list: ${OLDER_PLUGIN}`;
  const view = recordViewOf(plans.record);
  const all = parsed.values.all === true;
  const selected = view ? cardRows(view, isoDay(now), { all, inherit: openCoverWork(projectDir, plans), ...(parsed.values.tag ? { tag: parsed.values.tag } : {}) }) : [];
  const rows = parsed.values.unranked ? selected.filter(row => isUnranked(row.card)) : selected;
  if (parsed.values.json) return JSON.stringify({
    cards: rows.map(row => ({ ...row, version: view?.version(cardDocPath(row.card.id)) })),
    tags: view ? readTags(view) : [],
    live: isGoodToShow(plans.record),
    pending: plans.pending,
  });
  if (!view) return NO_RECORD;
  const flat = parsed.values.tag || parsed.values.unranked;
  const visible = flat || all ? rows : rows.filter(row => !isUnranked(row.card));
  const lines = flat ? rows.map(cardLine) : groupByTag(visible, view).flatMap((group) => [group.heading, ...group.rows.map((row) => indent(cardLine(row)))]);
  if (rows.length > visible.length) lines.push(pileLine(rows.length - visible.length));
  const notices = recordPortsOf(gitAt(projectDir, deps.runner), deps)?.changes?.replacements() ?? [];
  return [...notices, ...lines, cardsSummary(rows, all)].join("\n");
}

// What no single card can see; the doctor runs the same check on the local copy.
export function checkCards(projectDir: string, deps: PhaseDeps): string {
  const plans = readPlansAt(projectDir, deps, deps.now());
  if (plans.record.kind === "newer") return `card check: ${OLDER_PLUGIN}`;
  const view = recordViewOf(plans.record);
  if (!view) return NO_RECORD;
  const problems = cardProblems(view, loadEverySpec(projectDir, plans, deps.runner).nodes, newPlansIn(plans.record));
  if (problems.length === 0) return "card check: clean";
  return [...problems.map(({ path, problem }) => `${path}: ${problem}`), `card check: ${problems.length} ${problems.length === 1 ? "problem" : "problems"}`].join("\n");
}

function indent(text: string): string {
  return text.split("\n").map((line) => `  ${line}`).join("\n");
}
