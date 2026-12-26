import { projectChanged } from "./command-change";
import { mkdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

export interface FileEdit {
  file: string;
  text: string;
}

export interface FileRename {
  from: string;
  to: string;
}

export type EditPlan =
  | { kind: "ok"; edits: FileEdit[]; renames?: FileRename[]; removes?: string[] }
  | { kind: "unchanged"; reason: string }
  | { kind: "invalid"; reason: string };

export function applyEdits(plan: Extract<EditPlan, { kind: "ok" }>): void {
  for (const { from, to } of plan.renames ?? []) {
    mkdirSync(dirname(to), { recursive: true });
    renameSync(from, to);
  }
  for (const { file, text } of plan.edits) {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, text);
  }
  for (const file of plan.removes ?? []) rmSync(file, { force: true });
  if (plan.edits.length || plan.renames?.length || plan.removes?.length) projectChanged();
}
