import { readFileSync } from "node:fs";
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

export function linkedProcedure(source: string, heading: RegExp) {
  const section = source.split(heading)[1]?.split(/^## /m)[0] ?? "";
  const path = /\]\((references\/[\w/-]+\.md)\)/.exec(section)?.[1];
  if (!path) throw Error("No procedure linked from " + heading);
  return readFileSync(join(import.meta.dir, "../..", path), "utf8");
}
