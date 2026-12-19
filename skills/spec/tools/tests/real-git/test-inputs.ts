import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

export function snapshot(root: string): Record<string, string> {
  const pattern = "{skills,agents,hooks,codex-hooks,scripts,.claude-plugin,.codex-plugin}/**/*";
  const paths = new Bun.Glob(pattern).scanSync({ cwd: root, dot: true, onlyFiles: true });
  const inputs = [...paths, "bun.lock", "tsconfig.json", "bunfig.toml", "bunfig.fast.toml", "package.json"];
  const entries = inputs.map(path => [path, existsSync(join(root, path))
    ? Bun.CryptoHasher.hash("sha256", readFileSync(join(root, path)), "hex") : "absent"] as const);
  return Object.fromEntries([...entries, ["bun", Bun.revision]]);
}
