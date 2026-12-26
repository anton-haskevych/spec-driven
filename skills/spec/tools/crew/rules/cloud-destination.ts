import { appOf } from "../../runtime/identity";
import type { RuntimeId } from "../../runtime/sessions";

export interface CloudDestination {
  host: RuntimeId;
  home: string;
}

export function providerFor(by: string, requested: boolean, choices: readonly string[]): RuntimeId | "invalid" | undefined {
  if (!requested) return choices.length ? "invalid" : undefined;
  if (!by || new Set(choices).size > 1) return "invalid";
  const explicit = choices[0];
  switch (explicit) {
    case undefined: return appOf(by);
    case "claude": case "codex": return explicit;
  }
  return "invalid";
}

export function refillProblem(provider: RuntimeId | undefined): string | undefined {
  switch (provider) {
    case undefined: case "claude": return;
    case "codex": return "Automatic refills in Codex Cloud aren't available yet. The existing crew limits are unchanged.";
  }
}
