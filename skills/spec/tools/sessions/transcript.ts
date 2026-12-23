import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { isRecord } from "../core/frontmatter";
import { parseJson } from "../core/json";

// `<claudeHome>/projects/<encoded cwd>/<sessionId>.jsonl`. The folder name encodes the cwd the session
// started in, so it is searched for rather than rebuilt. `claude rm` keeps the file. A background
// session's short id (`claude agents`' `id`) is its session id's prefix, which is all a gone one leaves.
function transcriptOf(claudeHome: string, sessionIdOrPrefix: string): string | undefined {
  const projects = join(claudeHome, "projects");
  if (!existsSync(projects)) return undefined;
  for (const folder of readdirSync(projects)) {
    const dir = join(projects, folder);
    const exact = join(dir, `${sessionIdOrPrefix}.jsonl`);
    const file = existsSync(exact) ? exact : prefixMatch(dir, sessionIdOrPrefix);
    if (file) return readFileSync(file, "utf8");
  }
  return undefined;
}

export function lastTurnText(claudeHome: string, sessionIdOrPrefix: string): string | undefined {
  const text = transcriptOf(claudeHome, sessionIdOrPrefix);
  return text === undefined ? undefined : parseTurn(text).reply;
}

export function lastPrompt(claudeHome: string, sessionId: string): string | undefined {
  const text = transcriptOf(claudeHome, sessionId);
  return text === undefined ? undefined : parseTurn(text).prompt;
}

function prefixMatch(dir: string, prefix: string): string | undefined {
  if (!statSync(dir).isDirectory()) return undefined;
  const name = readdirSync(dir).find((entry) => entry.startsWith(prefix) && entry.endsWith(".jsonl"));
  return name ? join(dir, name) : undefined;
}

// Everything the assistant said since the last prompt; tool results come back as user entries too.
function parseTurn(jsonl: string): { prompt?: string; reply: string } {
  let prompt: string | undefined;
  const replies: string[][] = [];
  let end = jsonl.length;
  while (end > 0) {
    const newline = jsonl.lastIndexOf("\n", end - 1);
    const entry = parseJson(jsonl.slice(newline + 1, end));
    end = newline;
    if (!isRecord(entry) || !isRecord(entry.message)) continue;
    const content = entry.message.content;
    if (entry.type === "user" && isPrompt(content)) {
      prompt = typeof content === "string" ? content : textBlocks(content).join("\n");
      break;
    }
    if (entry.type === "assistant") replies.push(textBlocks(content));
  }
  return { reply: replies.reverse().flat().join("\n"), ...(prompt !== undefined && { prompt }) };
}

function isPrompt(content: unknown): boolean {
  return typeof content === "string" || textBlocks(content).length > 0;
}

function textBlocks(content: unknown): string[] {
  if (!Array.isArray(content)) return [];
  return content.flatMap((block) => (isRecord(block) && block.type === "text" && typeof block.text === "string" ? [block.text] : []));
}
