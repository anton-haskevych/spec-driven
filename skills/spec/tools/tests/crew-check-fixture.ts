import type { CannedRuns } from "./stub-runner";

export function agentList(cwd: string): CannedRuns {
  const agent = { id: "f1a579ba", sessionId: "f1a579ba-0000", cwd, state: "done", kind: "background" };
  return [[["claude", "agents"], { stdout: JSON.stringify([agent]) }]];
}

export const turn = (text: string) =>
  [JSON.stringify({ type: "user", message: { content: "go" } }), JSON.stringify({ type: "assistant", message: { content: [{ type: "text", text }] } })].join("\n");
