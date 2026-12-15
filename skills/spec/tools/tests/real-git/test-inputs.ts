import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { isRecord } from "../../core/frontmatter";
import { parseJson } from "../../core/json";

export function snapshot(root: string): Record<string, string> {
  const pattern = "{skills,agents,hooks,codex-hooks,scripts,.claude-plugin,.codex-plugin}/**/*";
  const paths = new Bun.Glob(pattern).scanSync({ cwd: root, dot: true, onlyFiles: true });
  const inputs = [...paths, "bun.lock", "tsconfig.json", "bunfig.toml", "package.json"];
  const entries = inputs.map(path => [path, existsSync(join(root, path))
    ? Bun.CryptoHasher.hash("sha256", readFileSync(join(root, path)), "hex") : "absent"] as const);
  return Object.fromEntries([...entries, ["bun", Bun.revision]]);
}

const feedbackFile = (root: string) => join(root, "node_modules/.cache/test-feedback.json");

export function lastPass(root: string) {
  const file = feedbackFile(root);
  const prior = existsSync(file) ? parseJson(readFileSync(file, "utf8")) : undefined;
  if (isRecord(prior) && isRecord(prior.inputs) && Array.isArray(prior.owed) && prior.owed.every(path => typeof path === "string" && path.endsWith(".git.test.ts")))
    return { inputs: prior.inputs, owed: prior.owed as string[] };
}

export function rememberPass(root: string, inputs: Record<string, string>, affected: string[]) {
  const owed = [...new Set([...(lastPass(root)?.owed ?? []), ...affected])].filter(name => Object.hasOwn(inputs, name)).sort();
  const path = feedbackFile(root);
  mkdirSync(dirname(path), { recursive: true });
  const next = path + "." + process.pid;
  writeFileSync(next, JSON.stringify({ inputs, owed }));
  renameSync(next, path);
}
