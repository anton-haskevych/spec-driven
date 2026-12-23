import { appendFileSync } from "node:fs";


export function nativeTurns(file: string, cwd: string, sessionId: string) {
  let parentUuid: string | null = null;
  let index = 0;
  function row() {
    const uuid = crypto.randomUUID();
    const base = { uuid, parentUuid, isSidechain: false, cwd, sessionId, entrypoint: "cli", userType: "external" };
    parentUuid = uuid;
    return base;
  }
  const write = (value: object) => appendFileSync(file, JSON.stringify(value) + "\n");
  return {
    user(content: string, extra: object = {}) {
      const promptId = crypto.randomUUID();
      const base = row();
      index++;
      write({ ...base, type: "user", promptId, turnPromptId: promptId, turnOrigin: "human", promptSource: "typed",
        turnPosition: { promptIndex: index, turnIndex: index }, message: { role: "user", content }, ...extra });
      return base.uuid;
    },
    final(text: string, stop_reason = "end_turn", extra: object = {}) {
      write({ ...row(), type: "assistant", message: { role: "assistant", stop_reason, content: [{ type: "text", text }] }, ...extra });
      write({ ...row(), type: "system", subtype: "turn_duration" });
    },
    tool() {
      write({ ...row(), type: "assistant", message: { role: "assistant", stop_reason: "tool_use",
        content: [{ type: "tool_use", id: "tool-1", name: "Bash", input: {} }] } });
    },
    agents(inputs: readonly { description: string; prompt: string; run_in_background: false }[]) {
      const content = inputs.map(input => ({ type: "tool_use", id: crypto.randomUUID(), name: "Agent", input }));
      write({ ...row(), type: "assistant", message: { role: "assistant", id: crypto.randomUUID(), stop_reason: "tool_use", content } });
      return content.map(({ id }) => (text: string, agentId = crypto.randomUUID()) => {
        const report = [{ type: "text", text }];
        write({ ...row(), type: "user", toolUseResult: { status: "completed", agentId, content: report },
          message: { role: "user", content: [{ type: "tool_result", tool_use_id: id, content: report }] } });
      });
    },
  };
}

