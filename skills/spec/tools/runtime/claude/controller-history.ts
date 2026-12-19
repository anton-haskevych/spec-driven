import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { isRecord } from "../../core/frontmatter";
import { parseJson } from "../../core/json";

export function claudeHistory(home: string, owner: string, root: string) {
  if (!/^[a-z0-9-]+$/i.test(owner) || owner.startsWith("codex-")) return;
  const projects = join(home, "projects");
  const messages: string[] = [];
  for (const dir of readdirSync(projects, { withFileTypes: true })) {
    if (!dir.isDirectory()) continue;
    const file = join(projects, dir.name, owner + ".jsonl");
    let text: string;
    try { text = readFileSync(file, "utf8"); }
    catch (error) {
      if (error instanceof Error && "code" in error && error.code === "ENOENT") continue;
      throw error;
    }
    for (const raw of text.split("\n")) {
      const row = parseJson(raw);
      if (!isRecord(row) || row.cwd !== root || row.sessionId !== owner || row.isSidechain || !isRecord(row.message)
        || (row.type !== "user" && row.type !== "assistant")) continue;
      const content = row.message.content;
      if (typeof content === "string") messages.push(row.type + " · " + content);
      else if (Array.isArray(content)) for (const part of content)
        if (isRecord(part) && part.type === "text" && typeof part.text === "string") messages.push(row.type + " · " + part.text);
    }
  }
  return messages;
}
