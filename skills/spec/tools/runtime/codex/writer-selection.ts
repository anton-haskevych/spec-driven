import { join } from "node:path";
import { isRecord } from "../../core/frontmatter";
import type { Result } from "../../core/result";
import { type SessionRef, type SourceRef } from "../sessions";
import { checkoutPath, terminalWord } from "../../launch/request";
import type { CandidateAssets } from "../package/candidate";
import { ALIASES } from "../package/contents";

interface Header { source: SourceRef; cwd: string; state: "complete" | "partial" | "unsupported" }
type Receipt = { ref: SessionRef; cwd: string; assetsAtLoad: CandidateAssets } & (
  | { kind: "claude-init"; init: unknown }
  | { kind: "claude-entry" }
  | { kind: "codex-skill"; params: unknown; result: unknown }
  | { kind: "codex-skill"; observed: {
      threadId: string; cwd: string; turnId: string; messageId: string; skill: unknown;
      restartReply?: { turnId: string; messageId: string; questionId: string };
    } }
);

export interface WriterSelectionSession {
  ref: SessionRef;
  cwd: string;
  active?: { kind: "claude-init"; uuid: string } | { kind: "codex-skill"; turn: unknown };
  receipts: readonly Receipt[];
}

type Observation = Header & { sessions: readonly WriterSelectionSession[] };

// A resume can reuse a session ID after changing packages. Never reconstruct the load pin from today's catalog.
export interface WriterSelectionPort {
  revision: string;
  read(cwd: string, source: SourceRef, signal: AbortSignal): Promise<Result<Observation>>;
}

const SKILLS = new Map([["skills/spec/SKILL.md", "spec"]]);
for (const [path, mode] of ALIASES) SKILLS.set(path, "spec-" + mode);

function token(value: unknown): value is string {
  return typeof value === "string" && value.length <= 512 && terminalWord(value) && value.trim() === value;
}

function absolutePath(value: unknown): value is string {
  return typeof value === "string" && value.length <= 4096 && checkoutPath(value);
}

export function selectedSkill(input: unknown, root: string) {
  if (!Array.isArray(input) || input.length > 32) return;
  let path: string | undefined;
  for (const item of input) {
    if (!isRecord(item)) return;
    if (item.type === "text" && typeof item.text === "string") continue;
    if (path || item.type !== "skill" || !token(item.name) || !absolutePath(item.path)) return;
    for (const [file, name] of SKILLS) {
      if (item.path === join(root, file) && (item.name === name || item.name === "spec-driven:" + name)) path = item.path;
    }
    if (!path) return;
  }
  return path;
}

