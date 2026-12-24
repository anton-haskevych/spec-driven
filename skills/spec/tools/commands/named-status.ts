import { isPhaseId, normalizePhaseHint, parseContextRequest } from "../context/request";
import type { Result } from "../core/result";

export interface NamedStatus {
  spec: string;
  phase?: string;
}

// `status <spec> [phase]` with one flag that says where it is read. Anything more was meant for something else.
export function namedStatus(args: readonly string[], flag: "--local" | "--published"): Result<NamedStatus> {
  const words = args.filter((word) => word !== flag);
  const { name, hint } = parseContextRequest(["status", ...words], () => true);
  if (!name || words.some((word) => word.startsWith("-") || !word.trim()) || words.length + 1 !== args.length || (hint && !isPhaseId(hint)))
    return { ok: false, reason: `use status <spec> [phase] ${flag}` };
  return { ok: true, value: { spec: name, ...(hint && { phase: normalizePhaseHint(hint) }) } };
}
