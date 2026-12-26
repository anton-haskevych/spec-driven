import type { FrontmatterData } from "../core/frontmatter";
import { stringArray } from "../core/read-fields";

// Only infra deploys are babysat: a merged PR touching `paths` goes through the `gate` section.
export interface DeploySetting {
  paths: string[];
  gate: string;
}

export function deploySetting(section: FrontmatterData, present: boolean, problems: string[]): DeploySetting | undefined {
  const paths = stringArray(section.paths, "deploy.paths", problems);
  const gate = gateName(section.gate, "deploy.gate", problems);
  if (paths.length > 0 && gate) return { paths, gate };
  if (present) problems.push("deploy needs both paths and gate");
  return undefined;
}

export function gateName(value: unknown, key: string, problems: string[]): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value === "string" && value.trim()) return value.trim();
  problems.push(`${key} must name a gates.md section`);
  return undefined;
}
