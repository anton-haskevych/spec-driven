import { existsSync } from "node:fs";
import { join } from "node:path";
import { BACKLOG_DIR, CLOSED_DIR } from "../backlog/items";
import { settingsReport } from "../playbook/settings-report";
import { markdownFilesIn, readTextIfExists } from "../core/files";
import { parseFrontmatter } from "../core/frontmatter";
import { playbooksForSpec } from "../playbook/playbooks";
import { renderPlaybooks } from "../playbook/render";
import { projectGuidance } from "./project-guidance";

const MODES = ["idea", "prep", "create"] as const;
export type PlanningMode = typeof MODES[number];

export function isPlanningMode(mode: string): mode is PlanningMode {
  return MODES.some((name) => name === mode);
}

export function planningBody(root: string, { mode, spec }: { mode: PlanningMode; spec?: string }): string {
  if (!spec) return settingsReport(root);
  const path = join("docs/specs", spec);
  const dir = join(root, path);
  const exists = (file: string) => existsSync(join(root, file));
  const idea = join(BACKLOG_DIR, spec + ".md");
  const closed = join(BACKLOG_DIR, CLOSED_DIR, spec + ".md");
  const books = mode !== "idea" && exists(join(path, "CLAUDE.md")) ? playbooksForSpec(root, { name: spec, dir }) : [];
  const research = join(dir, "research");
  const snapshots = markdownFilesIn(research);
  const files = ["CLAUDE.md", "seed.md", "product-brief.md", ...snapshots.map((name) => join("research", name))];
  const existing = files.filter((file) => existsSync(join(dir, file)));
  return [
    "Check duplicates with list table <keywords> and overlap with graph files <paths>. Keep the user's words and approval stops.",
    exists(idea) ? `Read ${idea} first. Preserve its wording, priority and due date.` :
      exists(closed) ? `Already closed at ${closed}. Preserve the resolution and do not recreate the idea.` : `No open idea at ${idea}.`,
    mode !== "idea" && existing.length ? `Read and preserve prep evidence in ${path}/: ${existing.join(", ")}.` : "",
    mode === "prep" && existing.includes("product-brief.md") ? resumedPrep(research, snapshots) : planningSteps(mode),
    settingsReport(root),
    projectGuidance(path, exists),
    books.length ? renderPlaybooks(books) : "",
  ].filter(Boolean).join("\n\n");
}

function resumedPrep(research: string, snapshots: string[]): string {
  const lenses = prepLenses(research, snapshots);
  const next = !lenses.has("implementation") ? "continue implementation recon, then check craft findings"
    : !lenses.has("craft") ? "continue with the craft wave" : "run the lock check for both lenses";
  return [
    `prep in progress — brief present, ${snapshots.length} research snapshot(s). Preserve seed and earlier waves.`,
    "Read the brief and snapshots. If this brief has no explicit approval in the conversation, stop for user confirmation before recon.",
    `After confirmation, ${next}. Commit new findings and offer create in this same session.`,
  ].join(" ");
}

function planningSteps(mode: PlanningMode): string {
  switch (mode) {
    case "idea": return "Capture, close with evidence or drop with a reason. Use prep for promotion. Check the backlog file with doctor <slug>.";
    case "prep": return "Agree on the name and scope. Commit the product brief and stop for user confirmation before recon. A resumed brief still needs that approval. Preserve seed and wave 0. Commit implementation and craft findings, then offer create in this same session.";
    case "create": return "Use approved prep findings in this session when present. A thread ID does not prove approval. Brief approval covers recon only. Obtain explicit agreement on design and phasing before writing. Check graph, doctor, gates and ready. Leave independent review pending.";
  }
}

function prepLenses(research: string, snapshots: string[]): ReadonlySet<"implementation" | "craft"> {
  const lenses = new Set<"implementation" | "craft">();
  for (const name of snapshots) {
    const parsed = parseFrontmatter(readTextIfExists(join(research, name)) ?? "");
    if (parsed.kind !== "ok" || !parsed.body.trim()) continue;
    const { lens, wave } = parsed.data;
    if (lens === "craft" || (lens === "implementation" && typeof wave === "number" && Number.isInteger(wave) && wave > 0)) lenses.add(lens);
  }
  return lenses;
}
