import { SPEC_NAME } from "../core/spec-folders";
import { isPhaseId, normalizePhaseHint, SUB_COMMANDS } from "../context/request";

export interface LaunchTitle {
  spec: string;
  sub: string;
  phase?: string;
  // babysit's PR group: its title is `<spec> babysit <group>`.
  group?: string;
}

export { SPEC_NAME };

const PR_GROUP = /^[a-z0-9]+$/i;

export function isPrGroup(token: string): boolean {
  return PR_GROUP.test(token);
}

// The phase keeps `claude -n` names distinct; they become the claims' session names.
export function launchTitle(spec: string, sub: string, phase?: string): string {
  return [spec, sub, ...(phase === undefined ? [] : [normalizePhaseHint(phase)])].join(" ");
}

export const launchedLine = (id: string, title: string) => `Launched: background ${id} · ${title}`;

export function parseLaunchTitle(name: string): LaunchTitle | undefined {
  const [spec, sub, phase, ...extra] = name.split(" ");
  if (!spec || !sub || extra.length > 0 || !SPEC_NAME.test(spec) || !SUB_COMMANDS.has(sub)) return undefined;
  if (phase === undefined) return { spec, sub };
  if (sub === "babysit") return isPrGroup(phase) ? { spec, sub, group: phase } : undefined;
  return isPhaseId(phase) ? { spec, sub, phase: normalizePhaseHint(phase) } : undefined;
}
