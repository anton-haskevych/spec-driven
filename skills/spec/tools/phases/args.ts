import { normalizedRef } from "../core/phase-ref";
import { readReasons, type WaitReasons } from "../core/wait-reasons";
import { isWorkKind, WORK_KINDS } from "../core/work-kind";
import { GATE_KINDS, isGateKind } from "../core/gate";
import type { PhaseFields } from "./set";

import { parseArgs, type ParseArgsOptionsConfig } from "node:util";

const CODE_FLAG_VALUES: Record<string, boolean> = { true: true, false: false };

export function parseFlags<T extends ParseArgsOptionsConfig>(args: readonly string[], options: T) {
  try {
    return parseArgs({ args: [...args], options, allowPositionals: true, strict: true } as const);
  } catch {
    return undefined;
  }
}

export function parseCodeFlag(raw: string | undefined): boolean | undefined | string {
  if (raw === undefined) return undefined;
  return Object.hasOwn(CODE_FLAG_VALUES, raw) ? CODE_FLAG_VALUES[raw] : `--code must be true or false, not "${raw}"`;
}

export function idList(raw: string | undefined): string[] {
  return (raw ?? "").split(",").map(normalizedRef).filter(Boolean);
}

export const SET_USAGE = 'phase set <spec> <phase> [--work design|code|setup|check|ask] [--why "ref=reason"]… [--needs a,b|none] [--needs-merged a,b|none] [--needs-deployed a,b|none] [--same-files-as a,b|none] [--pr X|none] [--gate design|outward|none] [--title "<title>"] [--outcome "<sentence>"]';

const OPTIONS = { why: { type: "string", multiple: true }, work: { type: "string" }, needs: { type: "string" }, "needs-merged": { type: "string" }, "needs-deployed": { type: "string" }, "same-files-as": { type: "string" }, pr: { type: "string" }, gate: { type: "string" }, title: { type: "string" }, outcome: { type: "string" } } as const;
const NONE = "none";

export function parsePhaseSet(args: readonly string[]) {
  const parsed = parseFlags(args, OPTIONS);
  const [specName, phase] = parsed?.positionals ?? [];
  if (!parsed || !specName || !phase) return `usage: ${SET_USAGE}`;
  const fields = fieldsOf(parsed.values);
  if (typeof fields === "string") return `phase set: ${fields}`;
  if (Object.keys(fields).length === 0) return `usage: ${SET_USAGE}`;
  return { specName, phase, fields };
}

function fieldsOf(values: { why?: string[]; work?: string; needs?: string; "needs-merged"?: string; "needs-deployed"?: string; "same-files-as"?: string; pr?: string; gate?: string; title?: string; outcome?: string }): PhaseFields | string {
  const why = parseWhy(values.why);
  if (typeof why === "string") return why;
  const work = values.work;
  if (work !== undefined && !isWorkKind(work)) return `--work must be one of ${WORK_KINDS.join(", ")}`;
  const gate = values.gate === undefined || values.gate === NONE || isGateKind(values.gate) ? values.gate : undefined;
  if (values.gate !== undefined && gate === undefined) return `--gate must be ${GATE_KINDS.join(", ")} or none, not "${values.gate}"`;
  const title = values.title?.trim();
  if (values.title !== undefined && !title) return "--title can't be empty";
  return {
    ...(why && { why }),
    ...(work && { work }),
    ...(values.needs !== undefined ? { needs: ids(values.needs) } : {}),
    ...(values["needs-merged"] !== undefined ? { needsMerged: ids(values["needs-merged"]) } : {}),
    ...(values["needs-deployed"] !== undefined ? { needsDeployed: ids(values["needs-deployed"]) } : {}),
    ...(values["same-files-as"] !== undefined ? { sameFilesAs: ids(values["same-files-as"]) } : {}),
    ...(values.pr !== undefined ? { pr: values.pr === NONE ? null : values.pr.trim() } : {}),
    ...(gate !== undefined ? { gate: gate === NONE ? null : gate } : {}),
    ...(title ? { title } : {}),
    ...(values.outcome !== undefined ? { outcome: values.outcome.trim() } : {}),
  };
}

function ids(raw: string): string[] {
  return raw === NONE ? [] : idList(raw);
}

export function parseWhy(values: readonly string[] | undefined): WaitReasons | string | undefined {
  if (!values) return;
  const reasons = new Map<string, string>();
  for (const pair of values) {
    const at = pair.indexOf("=");
    const ref = normalizedRef(pair.slice(0, at));
    const reason = pair.slice(at + 1).trim();
    if (at < 1 || !ref || !reason || /[\r\n]/.test(pair) || reasons.has(ref)) return 'use --why "ref=one line" once per wait';
    reasons.set(ref, reason);
  }
  return readReasons(Object.fromEntries(reasons));
}
