import { lstatSync } from "node:fs";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import { isRecord } from "../core/frontmatter";

export interface PatchPaths {
  changed: string[];
  removed: string[];
}

const HEADER = /^\*\*\* (Add|Update|Delete) File: (.+)$/;
const MOVE = "*** Move to: ";

// Only control lines carry paths. Hunk contents, including lookalike headers with a diff prefix, are opaque.
export function patchPaths(input: unknown, cwd: string): PatchPaths | undefined {
  if (!isRecord(input) || typeof input.command !== "string" || input.command.includes("\0") || !isAbsolute(cwd)) return undefined;
  const lines = input.command.trim().split(/\r?\n/);
  if (lines.shift() !== "*** Begin Patch" || lines.pop() !== "*** End Patch" || !lines.length) return undefined;
  const changed = new Set<string>();
  const removed = new Set<string>();
  for (let i = 0; i < lines.length;) {
    const match = HEADER.exec(lines[i++] ?? "");
    if (!match?.[2]?.trim()) return undefined;
    const [, action, name] = match;
    const file = resolve(cwd, name!);
    const move = action === "Update" && lines[i]?.startsWith(MOVE);
    if (action === "Delete" || move) {
      removed.add(file);
      changed.delete(file);
    }
    if (action !== "Delete") {
      const destination = move ? lines[i++]?.slice(MOVE.length) : name;
      if (!destination?.trim()) return undefined;
      const target = resolve(cwd, destination);
      changed.add(target);
      removed.delete(target);
    }
    const start = i;
    while (i < lines.length && !HEADER.test(lines[i]!)) {
      const line = lines[i++]!;
      if (action === "Delete" || (action === "Add" && !line.startsWith("+"))) return undefined;
      if (action === "Update" && !/^(?:[ +\-]|@@(?: |$)|\*\*\* End of File$|$)/.test(line)) return undefined;
    }
    if (action === "Update" && start === i && !move) return undefined;
  }
  return { changed: [...changed], removed: [...removed] };
}

export function projectPath(root: string, file: string): string | undefined {
  const path = relative(root, file);
  if (!path || path === ".." || path.startsWith(`..${sep}`) || isAbsolute(path)) return undefined;
  let current = root;
  for (const segment of path.split(sep)) {
    current = join(current, segment);
    if (lstatSync(current, { throwIfNoEntry: false })?.isSymbolicLink()) return undefined;
  }
  return path;
}
