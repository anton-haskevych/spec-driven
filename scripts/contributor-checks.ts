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

export async function feedback(root: string, event: unknown): Promise<string | undefined> {
  if (!isRecord(event) || event.hook_event_name !== "PostToolUse" || typeof event.cwd !== "string" || !isAbsolute(event.cwd)) return;
  const cwd = realpathSync(event.cwd);
  if (gitRoot(cwd) !== root) return;
  const files = editedFiles(event.tool_name, event.tool_input, cwd).filter(file => file.endsWith(".ts")).slice(0, 8);
  const lines = new Set<string>();
  for (const file of files) {
    const path = projectPath(root, file);
    if (!path || gitRoot(dirname(file)) !== root) continue;
    const info = lstatSync(file, { throwIfNoEntry: false });
    if (!info?.isFile() || info.size > 128 * 1024) continue;
    const { contributorChecks, runtimeSource } = await import("../skills/spec/tools/tests/contributor-checks");
    if (!runtimeSource(path)) continue;
    for (const line of contributorChecks(path, readFileSync(file, "utf8"))) {
      lines.add(line);
      if (lines.size === 3) break;
    }
    if (lines.size === 3) break;
  }
  const additionalContext = [...lines].join("\n").slice(0, 1500);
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
