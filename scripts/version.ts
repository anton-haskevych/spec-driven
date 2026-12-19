import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";

const manifests = [".claude-plugin/plugin.json", ".codex-plugin/plugin.json", ".claude-plugin/marketplace.json"];

function declarations(root: string) {
  return manifests.map(file => {
    const path = join(root, file);
    const data = JSON.parse(readFileSync(path, "utf8"));
    const plugins = file.endsWith("/marketplace.json") ? data.plugins : [data];
    const matches = plugins.filter((item: { name: string }) => item.name === "spec-driven");
    if (matches.length !== 1 || typeof matches[0].version !== "string" || !matches[0].version.trim())
      throw Error(`Expected one versioned spec-driven entry in ${file}`);
    return { path, data, plugin: matches[0] };
  });
}

export function syncVersions(root: string, set?: string): string {
  if (set !== undefined) {
    if (!set.trim()) throw Error("Expected a version");
    for (const { path, data, plugin } of declarations(root)) {
      plugin.version = set;
      writeFileSync(path, JSON.stringify(data, null, 2) + "\n");
    }
  }
  const versions = declarations(root);
  const expected = set ?? versions[0]!.plugin.version;
  if (versions.some(({ plugin }) => plugin.version !== expected))
    throw Error("Version declarations disagree:\n" + versions.map(({ path, plugin }) => `  ${path}: ${plugin.version}`).join("\n"));
  return expected;
}

if (import.meta.main) {
  const { values } = parseArgs({ args: Bun.argv.slice(2), options: { set: { type: "string" } } });
  console.log("All version declarations match: " + syncVersions(join(import.meta.dir, ".."), values.set));
}
