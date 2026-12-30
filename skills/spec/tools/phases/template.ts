import type { GateKind } from "../core/gate";
import { isCode, type WorkKind } from "../core/work-kind";
import type { WaitReasons } from "../core/wait-reasons";

export interface PhaseFileEdges {
  work?: WorkKind;
  why?: WaitReasons;
  gate?: GateKind;
  needs?: readonly string[];
  needsMerged?: readonly string[];
  needsDeployed?: readonly string[];
  sameFilesAs?: readonly string[];
  pr?: string;
  code?: boolean;
}

export interface PhaseFileInput {
  id: string;
  title: string;
  edges: PhaseFileEdges;
  items?: readonly string[];
  // A joined spec: its tasks are on the board, so the file names no deliverables.
  onBoard?: boolean;
}

const GOAL = "**Goal:** <one-sentence phase goal>", GUIDANCE = "<how to approach this phase>";
const PLACEHOLDER_ITEM = "- [ ] <specific deliverable>";
export const ON_BOARD = "The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.";

export function slugify(title: string): string {
  return title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function phasePointer(id: string, title: string): string {
  return `phases/phase-${id.toLowerCase()}-${slugify(title)}.md`;
}

export function progressLine(id: string, title: string, pointer: string): string {
  return `- [ ] Phase ${id} — ${title} → \`${pointer}\``;
}

export function phaseFileText({ id, title, edges, items, onBoard }: PhaseFileInput): string {
  const deliverables = onBoard ? [ON_BOARD] : items && items.length > 0 ? items : [PLACEHOLDER_ITEM];
  return [
    frontmatter(edges),
    "",
    `# Phase ${id} — ${title}`,
    "",
    GOAL,
    "",
    "**Outcome:** <plain words: what changes for the user · cost · risk>",
    "",
    "**Files to touch:**",
    "- <path/to/file>",
    "",
    "## Implementation guidance",
    "",
    GUIDANCE,
    "",
    "## Deliverables",
    "",
    ...deliverables,
    "",
  ].join("\n");
}

// `phase add` writes the file, and nobody has written in it yet.
export const isUntouched = (text: string): boolean => text.includes(GOAL) && text.includes(GUIDANCE);

function frontmatter(edges: PhaseFileEdges): string {
  const lines = [`needs: ${idList(edges.needs ?? [])}`];
  if (edges.needsMerged?.length) lines.push(`needs-merged: ${idList(edges.needsMerged)}`);
  if (edges.needsDeployed?.length) lines.push(`needs-deployed: ${idList(edges.needsDeployed)}`);
  if (edges.sameFilesAs?.length) lines.push(`same-files-as: ${idList(edges.sameFilesAs)}`);
  if (edges.pr) lines.push(`pr: ${edges.pr}`);
  if (edges.why) lines.push(`why: ${JSON.stringify(edges.why)}`);
  if (edges.gate) lines.push(`gate: ${edges.gate}`);
  if (edges.work) lines.push(`work: ${edges.work}`, `code: ${isCode(edges.work)}`);
  else if (edges.code === false) lines.push("code: false");
  return ["---", ...lines, "---"].join("\n");
}

function idList(ids: readonly string[]): string {
  return `[${ids.join(", ")}]`;
}
