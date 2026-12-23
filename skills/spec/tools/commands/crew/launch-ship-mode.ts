import { existsSync } from "node:fs";
import { findSpecs } from "../../core/spec-folders";
import type { BriefRequest } from "../../crew/brief";
import type { CrewDeps } from "../../crew/deps";
import { readSpecFields } from "../../graph/spec-fields";
import { readLocalPlans } from "../../plan/read-plans";
import { loadSettings } from "../../playbook/settings";

// The placed tree's copy: a fresh tree is cut from origin's default branch, where `spec.ts ship` lands.
// The spec's ship: wins; settings pr.ship is the project's default.
// An upgraded spec's ship mode is on the record, as last fetched: the overseer's tick fetched it.
export function shipOf(tree: string, spec: string, deps: CrewDeps): BriefRequest["ship"] {
  if (!existsSync(tree)) return undefined;
  const [folder] = findSpecs(tree, spec);
  const own = folder ? readSpecFields(folder.dir, readLocalPlans(tree, deps, deps.now()).fields(spec)).meta.ship : undefined;
  if (own) return { mode: own, from: "spec" };
  const fallback = loadSettings(tree).pr.ship;
  return fallback ? { mode: fallback, from: "settings" } : undefined;
}
