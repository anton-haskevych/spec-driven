import type { IsolatedRun } from "./isolated-run";

// One new Claude session without any memory of this conversation or settings of its user.

interface Asked {
  cwd: string;
  prompt: string;
  tools: string[];
  model?: string;
  // More of its command line.
  flags?: string[];
}

export function startAgent({ env, plugin }: IsolatedRun, { cwd, prompt, tools, model, flags = [] }: Asked) {
  return Bun.spawn(["claude", "-p", "--setting-sources", "project", "--strict-mcp-config", "--output-format", "json", "--add-dir", plugin,
    "--tools", tools.join(","), "--allowedTools", tools.join(","), ...(model ? ["--model", model] : []), ...flags, "--", prompt],
  { cwd, env, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
}

export interface AgentResult { result?: string; structured_output?: unknown }

export async function resultOf(agent: ReturnType<typeof startAgent>): Promise<AgentResult> {
  const [out, err] = await Promise.all([new Response(agent.stdout).text(), new Response(agent.stderr).text(), agent.exited]);
  try {
    return JSON.parse(out) as AgentResult;
  } catch {
    throw Error(`the agent gave no result: ${err || out}`);
  }
}

// It and everything it started, so that no command of it goes on.
export async function killWithChildren(agent: ReturnType<typeof startAgent>): Promise<void> {
  const parents = Bun.spawnSync(["ps", "-A", "-o", "pid=,ppid="]).stdout.toString().trim().split("\n").map((line) => line.trim().split(/\s+/).map(Number));
  const family = [agent.pid];
  for (const pid of family) family.push(...parents.flatMap(([child, parent]) => parent === pid && child !== undefined ? [child] : []));
  for (const pid of family) {
    try {
      process.kill(pid, "SIGKILL");
    } catch {
      // It ended meanwhile.
    }
  }
  await agent.exited;
}
