import { createHash } from "node:crypto";
import { lstatSync } from "node:fs";
import { dirname } from "node:path";
import { isRecord } from "../core/frontmatter";
import { gitAt, stateDir, type Git } from "../core/git";
import { parseJson } from "../core/json";
import type { Result } from "../core/result";
import type { Runner } from "../core/run";
import { readIfPresent } from "./atomic-file";
import type { Reservation } from "./managed-owner";
import { validClaimSha } from "./remote-documents";

export interface HandoffRequest {
  spec: string;
  phase: string;
  expected: Reservation;
  head: string;
  defaultBranch: string;
  docs: "branch" | "main";
  plan: { kind: "files" } | { kind: "joined"; recordHead: string };
  note: string | null;
  approvedHeads?: { branch: string; main: string; board: string | null };
}

export interface ReleaseEvidence {
  request: HandoffRequest;
  main: string;
  board: string | null;
}

const missing = { ok: false, reason: "missing or changed handoff release evidence" } as const;

function digest(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}

function receiptPath(git: Git, request: HandoffRequest): Result<string> {
  return stateDir(git, "release-" + digest(JSON.stringify(request)) + ".json");
}

function intent(evidence: ReleaseEvidence, mirror: string): string {
  const { main, board } = evidence;
  return JSON.stringify({ schemaVersion: 1, main, board, mirror, checksum: digest(JSON.stringify([evidence.request, main, board, mirror])) });
}

function readIntent(file: string): string | undefined {
  if (!lstatSync(dirname(file)).isDirectory() || !lstatSync(file, { throwIfNoEntry: false })?.isFile()) return;
  return readIfPresent(file);
}

export function readRelease(dir: string, request: HandoffRequest, runner: Runner): Result<ReleaseEvidence> {
  try {
    const path = receiptPath(gitAt(dir, runner), request);
    if (!path.ok) return path;
    const text = readIntent(path.value);
    const record = text && parseJson(text);
    if (!isRecord(record) || typeof record.mirror !== "string") return missing;
    const { main, board } = record;
    if (typeof main !== "string" || !validClaimSha(main) ||
      (board !== null && (typeof board !== "string" || !validClaimSha(board)))) return missing;
    const evidence = { request: structuredClone(request), main, board };
    return text === intent(evidence, record.mirror) ? { ok: true, value: evidence } : missing;
  } catch { return missing; }
}

