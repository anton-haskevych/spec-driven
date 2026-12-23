import { deliveryFinding } from "../ready/delivery";
import { inCrews } from "./crew/open-crews";
import { previewCrew } from "./crew/preview-crew";
import { executionDeps } from "./crew/runtime";
import { parseArgs } from "node:util";
import { listSpecs } from "../core/spec-folders";
import { systemRunner, type Runner } from "../core/run";
import { nodesFromSpecs } from "../graph/nodes";
import { readPlansAt, type PlanReadDeps } from "../plan/read-plans";
import { specLayout } from "../pr/groups";
import { buildOrder } from "../ready/build-order";
import { shipAloneSuggestions } from "../ready/independent-groups";
import { readySet } from "../ready/ready-set";
import { neighborsOf } from "../ready/neighbors";
import { renderBuildOrder, renderPrGroups, renderReadySet } from "../ready/render";

export const READY_USAGE = "ready <spec-name> [--order]";

export interface ReadyRequest {
  spec: string;
  order: boolean;
}

export function parseReadyArgs(args: readonly string[]): ReadyRequest | string {
  try {
    const { values, positionals } = parseArgs({ args: [...args], options: { order: { type: "boolean" } }, allowPositionals: true, strict: true });
    const [spec, ...extra] = positionals;
    return spec === undefined || extra.length > 0 ? `usage: ${READY_USAGE}` : { spec, order: values.order === true };
  } catch {
    return `usage: ${READY_USAGE}`;
  }
}

export async function readyCommand(projectDir: string, args: readonly string[], runner: Runner = systemRunner): Promise<string> {
  const request = parseReadyArgs(args);
  if (typeof request === "string") return request;
  if (!request.order) return readyFor(projectDir, request.spec, { runner }, new Date());
  const order = orderReport(projectDir, request.spec, runner);
  if (order.startsWith("ready:")) return order;
  return order + "\n" + await inCrews(projectDir, { deps: { ...executionDeps(), runner } }, (crews, deps) => previewCrew(projectDir, request.spec, crews, deps));
}

function readyFor(projectDir: string, specName: string | undefined, deps: PlanReadDeps, now: Date): string {
  if (!specName) return `usage: ${READY_USAGE}`;
  const specs = listSpecs(projectDir);
  const spec = specs.find(entry => entry.name === specName);
  if (!spec) return `ready: no spec named ${specName}`;
  const plans = readPlansAt(projectDir, deps, now);
  const state = plans.state(spec);
  return `${renderReadySet(readySet(state, nodesFromSpecs(specs, plans)))}\n\n${renderPrGroups(state)}`;
}

export function orderReport(projectDir: string, specName: string, runner: Runner = systemRunner, now: Date = new Date()): string {
  const specs = listSpecs(projectDir);
  const spec = specs.find(entry => entry.name === specName);
  if (!spec) return `ready: no spec named ${specName}`;
  const plans = readPlansAt(projectDir, { runner }, now);
  const state = plans.state(spec);
  const nodes = nodesFromSpecs(specs, plans);
  const branch = nodes.get(spec.name)?.specBranch;
  const neighbors = neighborsOf(nodes, plans.state);
  const suggested = shipAloneSuggestions(state, nodes, plans.joined(spec.name), neighbors);
  const layout = specLayout(state, branch ?? { cutFrom: "", shipAlone: suggested.map(({ group }) => group) });
  const order = renderBuildOrder(buildOrder(state, nodes), specLayout(state, branch ?? { cutFrom: "", shipAlone: [] }), suggested);
  const issue = deliveryFinding(state, nodes, layout, plans.joined(spec.name), neighbors);
  return issue ? order + "\n" + issue : order;
}
