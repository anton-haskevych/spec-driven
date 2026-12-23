import type { Result } from "../core/result";
import type { SourceRef } from "../runtime/sessions";
import { launchRequest } from "./request";
import { launchTitle } from "./title";

interface Installation {
  source: SourceRef;
  root: string;
  version: string;
  revision: string;
  skill: string;
}

export type InteractiveTarget = {
  spec: string;
  phase: string;
  group: string;
  branch: string;
  cwd: string;
  commit: string;
  installation: Installation;
} & ({ mode: "execute" | "resume" } | { mode: "babysit"; prNumber: number; hold: boolean });

export function interactivePhase(args: readonly string[]): Result<{ mode: "execute" | "resume"; spec: string; phase: string }> {
  const [mode] = args;
  if ((mode === "execute" || mode === "resume") && args.length > 3)
    return { ok: false, reason: mode + " accepts no extra options. Hold is only available for PR babysit" };
  if ((mode !== "execute" && mode !== "resume") || args.length !== 3) {
    return { ok: false, reason: "interactive planning requires execute or resume with an explicit spec and phase" };
  }
  const parsed = launchRequest(args, "interactive");
  if (!parsed.ok) return parsed;
  const { spec, target: phase } = parsed.value;
  if (!phase) return { ok: false, reason: "missing launch phase" };
  return { ok: true, value: { mode, spec, phase } };
}

export function interactiveSelection(args: readonly string[]) {
  if (args[0] !== "babysit") return interactivePhase(args);
  const parsed = launchRequest(args, "interactive");
  if (!parsed.ok) return parsed;
  const { spec, target, hold } = parsed.value;
  if (!target || target.toLowerCase() === "hold" || launchTitle(spec, "babysit", target) !== [spec, "babysit", target].join(" "))
    return { ok: false, reason: "need an unambiguous PR group" } as const;
  return { ok: true, value: { mode: "babysit", spec, phase: target, hold } } as const;
}

