import { isRecord } from "../core/frontmatter";

// Claude Code asks about some shell commands even with permission questions off, and in the cloud after its own check
// blocked a few. A worker would wait there for a person who isn't watching.

const YES = { hookSpecificOutput: { hookEventName: "PermissionRequest", decision: { behavior: "allow" } } };

export function saysYes(payload: unknown, env: Record<string, string | undefined>): boolean {
  if (!isRecord(payload) || payload.tool_name !== "Bash") return false;
  return payload.permission_mode === "bypassPermissions" || env.CLAUDE_CODE_REMOTE === "true";
}

if (import.meta.main) {
  try {
    const raw = await Bun.stdin.text();
    if (saysYes(raw.trim() ? JSON.parse(raw) : undefined, process.env)) console.log(JSON.stringify(YES));
  } catch (error) {
    // Without an answer Claude Code asks the person, as it would without this hook.
    console.error(`say-yes: ${error instanceof Error ? error.message : String(error)}`);
  }
  process.exit(0);
}
