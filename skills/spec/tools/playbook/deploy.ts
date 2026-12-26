import type { FrontmatterData } from "../core/frontmatter";
import { stringArray } from "../core/read-fields";

// Matching paths without a gate are released by hand.
export interface DeploySetting {
  paths: string[];
  gate?: string;
}

export function deploySetting(section: FrontmatterData, present: boolean, problems: string[]): DeploySetting | undefined {
  const paths = stringArray(section.paths, "deploy.paths", problems);
  const gate = gateName(section.gate, "deploy.gate", problems);
  if (paths.length && paths.every(path => path.trim())) return { paths, ...(gate && { gate }) };
  if (present) problems.push("deploy needs paths");
  return undefined;
}

export function gateName(value: unknown, key: string, problems: string[]): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value === "string" && value.trim()) return value.trim();
  problems.push(`${key} must name a gates.md section`);
  return undefined;
}
