import { isWorkKind } from "../../core/work-kind";
import { renderWritten } from "../../plan/phase-writer";
import { idList, parseCodeFlag, parseFlags, parseWhy } from "../../phases/args";
import type { PhaseContext } from "./context";

export const ADD_USAGE = 'phase add <spec> "<title>" [--after <id>] [--why "ref=reason"]… [--needs a,b] [--needs-merged a,b] [--needs-deployed a,b] [--pr X] --work design|code|setup|check|ask [--task "<deliverable>"]…';

const OPTIONS = { why: { type: "string", multiple: true }, work: { type: "string" }, after: { type: "string" }, needs: { type: "string" }, "needs-merged": { type: "string" }, "needs-deployed": { type: "string" }, pr: { type: "string" }, code: { type: "string" }, task: { type: "string", multiple: true } } as const;

export function phaseAdd(context: PhaseContext, args: readonly string[]): string | Promise<string> {
  const parsed = parseFlags(args, OPTIONS);
  const [specName, title] = parsed?.positionals ?? [];
  if (!parsed || !specName || !title?.trim()) return `usage: ${ADD_USAGE}`;
  const writer = context.writerFor(specName);
  if (typeof writer === "string") return `phase add: ${writer}`;
  const code = parseCodeFlag(parsed.values.code);
  if (typeof code === "string") return `phase add: ${code}`;
  const work = parsed.values.work;
  const why = parseWhy(parsed.values.why);
  if (typeof why === "string") return `phase add: ${why}`;
  const edges = { ...(why && { why }), ...(isWorkKind(work) && { work }), needs: idList(parsed.values.needs), ...listed("needsMerged", parsed.values["needs-merged"]), ...listed("needsDeployed", parsed.values["needs-deployed"]), ...(parsed.values.pr && { pr: parsed.values.pr }), ...(code !== undefined && { code }) };
  return renderWritten("add", writer.add({ title: title.trim(), after: parsed.values.after, edges, tasks: (parsed.values.task ?? []).map((task) => task.trim()).filter(Boolean) }));
}

function listed<K extends string>(key: K, raw: string | undefined) {
  return raw === undefined ? {} : { [key]: idList(raw) };
}
