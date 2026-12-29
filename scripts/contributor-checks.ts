import { lstatSync, readFileSync, realpathSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { isRecord } from "../skills/spec/tools/core/frontmatter";
import { parseJson } from "../skills/spec/tools/core/json";
import { gitRoot } from "../skills/spec/tools/core/spec-folders";
import { patchPaths } from "../skills/spec/tools/hooks/codex-patch";

function editedFiles(tool: unknown, input: unknown, cwd: string) {
  if (tool === "apply_patch") return patchPaths(input, cwd)?.changed ?? [];
  if (tool !== "Edit" && tool !== "Write" && tool !== "MultiEdit") return [];
  return isRecord(input) && typeof input.file_path === "string" ? [resolve(cwd, input.file_path)] : [];
}

function projectPath(root: string, file: string): string | undefined {
  const path = relative(root, file);
  if (!path || path === ".." || path.startsWith(`..${sep}`) || isAbsolute(path)) return undefined;
  let current = root;
  for (const segment of path.split(sep)) {
    current = join(current, segment);
    if (lstatSync(current, { throwIfNoEntry: false })?.isSymbolicLink()) return undefined;
  }
  return path;
}

const MAX_LINES = 3;

function destinations(root: string, edited: string[]) {
  const paths = new Set<string>();
  for (const file of edited) {
    if (!/\.[cm]?[jt]sx?$/.test(file)) continue;
    const path = projectPath(root, file);
    if (!path || gitRoot(dirname(file)) !== root) continue;
    if (lstatSync(file, { throwIfNoEntry: false })?.isFile()) paths.add(path);
  }
  return [...paths];
}

function lintErrors(root: string, paths: string[]) {
  const result = Bun.spawnSync([process.execPath, "lint", "--no-script", "--no-type-aware", "--quiet",
    "--format=unix", "--no-color", ...paths.map(path => "./" + path)], {
    cwd: root, timeout: 1800, maxBuffer: 128 * 1024,
  });
  if (result.exitCode === 0) return [];
  const output = result.stdout.toString() + result.stderr.toString();
  const errors = output.split("\n").filter(line => line.includes("[Error")).map(line => line.replace(root + sep, ""));
  return errors.length ? errors.slice(0, MAX_LINES) : ["Lint did not complete. Run bun lint on the edited destinations."];
}

async function addHints(lines: string[], root: string, paths: string[], deadline: number) {
  const { contributorChecks, runtimeSource } = await import("../skills/spec/tools/tests/contributor-checks");
  for (const path of paths) {
    if (performance.now() >= deadline || lines.length >= MAX_LINES) break;
    if (!runtimeSource(path)) continue;
    const file = join(root, path);
    if (lstatSync(file).size > 128 * 1024) continue;
    const hints = contributorChecks(path, readFileSync(file, "utf8"));
    lines.push(...hints.slice(0, MAX_LINES - lines.length));
  }
}

export async function feedback(root: string, event: unknown): Promise<string | undefined> {
  const deadline = performance.now() + 2400;
  if (!isRecord(event) || event.hook_event_name !== "PostToolUse" || typeof event.cwd !== "string" || !isAbsolute(event.cwd)) return;
  const cwd = realpathSync(event.cwd);
  if (gitRoot(cwd) !== root) return;
  const paths = destinations(root, editedFiles(event.tool_name, event.tool_input, cwd));
  if (!paths.length) return;
  const lines = lintErrors(root, paths);
  if (lines.length < MAX_LINES) {
    try {
      await addHints(lines, root, paths, deadline);
    } catch {
      // Missing optional development dependencies must not discard lint errors.
    }
  }
  const additionalContext = lines.join("\n").slice(0, 1500);
  if (additionalContext) return JSON.stringify({ hookSpecificOutput: { hookEventName: "PostToolUse", additionalContext } });
}

if (import.meta.main) {
  try {
    const input = await Bun.stdin.text();
    if (input.length <= 512 * 1024) {
      const response = await feedback(dirname(import.meta.dir), parseJson(input));
      if (response) console.log(response);
    }
  } catch {
    // Editor feedback is optional. The suite enforces these rules even without trusted hooks.
  }
}
