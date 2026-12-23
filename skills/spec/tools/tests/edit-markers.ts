import { realpathSync } from "node:fs";
import { join } from "node:path";
import type { Tree } from "./tree";

// Somebody of this process edits a phase on the board, and hasn't finished.
export function editMarker(tree: Tree, spec: string, phase: string): string {
  const root = realpathSync(tree.root), nonce = crypto.randomUUID();
  return tree.write(`.git/spec-board/workspace.legacy-${process.pid}-${nonce}`, `${nonce}|edit:${JSON.stringify([join(root, ".git"), root, spec, phase, []])}`);
}
