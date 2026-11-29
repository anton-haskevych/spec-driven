// JSONL builders for transcript fixtures, as Claude Code writes them.
export const line = (entry: object) => JSON.stringify(entry);
export const prompt = (text: string) => line({ type: "user", message: { role: "user", content: text } });
export const toolResult = (content = "ok") => line({ type: "user", message: { role: "user", content: [{ type: "tool_result", content }] } });
export const said = (text: string) => line({ type: "assistant", message: { role: "assistant", content: [{ type: "text", text }] } });
export const toolUse = () => line({ type: "assistant", message: { role: "assistant", content: [{ type: "tool_use", name: "Bash" }] } });

export interface Usage {
  input?: number;
  created?: number;
  read?: number;
}

// One API message is written once per content block, each line repeating its id and usage.
export const reply = (id: string, usage: Usage, extra: object = {}) =>
  line({
    type: "assistant",
    ...extra,
    message: {
      id,
      role: "assistant",
      content: [{ type: "text", text: "…" }],
      usage: { input_tokens: usage.input ?? 0, cache_creation_input_tokens: usage.created ?? 0, cache_read_input_tokens: usage.read ?? 0, output_tokens: 10 },
    },
  });
