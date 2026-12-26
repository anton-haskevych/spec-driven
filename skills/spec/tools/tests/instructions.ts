import { join } from "node:path";

const modes = new Bun.Glob("skills/spec/*.md");
export const references = new Bun.Glob("skills/spec/references/**/*.md");

export function isInstruction(path: string) {
  return modes.match(path) || references.match(path);
}

export function instructionFiles() {
  const root = join(import.meta.dir, "../../../..");
  return [modes, references].flatMap(pattern => [...pattern.scanSync({ cwd: root })]).sort();
}
