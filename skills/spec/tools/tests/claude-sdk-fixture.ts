import { appendFileSync } from "node:fs";

export function messages(path: string, cwd: string, sessionId: string) {
  let parentUuid: string | null = null;
  let turnIndex = 0;
  function record<T extends object>(row: T) {
    const uuid = crypto.randomUUID();
    const entry = { ...row, uuid, parentUuid, sessionId, cwd, isSidechain: false, entrypoint: "sdk-cli" };
    appendFileSync(path, JSON.stringify(entry) + "\n");
    parentUuid = uuid;
    return { ...row, uuid, session_id: sessionId };
  }
  function user(content: string) {
    const message = { role: "user", content };
    const promptId = crypto.randomUUID();
    turnIndex++;
    record({ type: "user", message, turnOrigin: "sdk", rowSource: "local", promptSource: "sdk", promptId, turnPromptId: promptId,
      turnPosition: { promptIndex: 0, turnIndex } });
    return { type: "user", message };
  }
  function bash(command: string) {
    const id = crypto.randomUUID();
    const call = record({ type: "assistant", message: { role: "assistant", stop_reason: "tool_use", content: [
      { type: "tool_use", name: "Bash", id, input: { command } },
    ] } });
    return { call, finish: (content: string) => record({ type: "user", message: { role: "user",
      content: [{ type: "tool_result", tool_use_id: id, content }] } }) };
  }
  const final = (text: string) => record({ type: "assistant", message: { role: "assistant", stop_reason: "end_turn", content: [{ type: "text", text }] } });
  return { user, bash, final };
}
