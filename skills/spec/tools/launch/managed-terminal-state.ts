import { createHash } from "node:crypto";
import { lstatSync, mkdirSync, readdirSync, readFileSync } from "node:fs";
import { join, sep } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { createExclusive } from "../claims/atomic-file";
import { isPrGroup } from "../claims/pr-claim";
import { fullCommit } from "../core/commit";
import { isRecord } from "../core/frontmatter";
import { parseJson } from "../core/json";
import { samePhase } from "../core/phase-title";
import type { Result } from "../core/result";
import { prBranch } from "../plan/docs/pr-doc";
import { sameSession } from "../runtime/identity";
import type { SessionRef } from "../runtime/sessions";
import type { VerifyLease } from "../workspaces/coordination";
import { canonicalPath } from "../workspaces/list";
import { interactiveSelection, type InteractiveTarget } from "./interactive";
import { checkoutPath, terminalWord } from "./request";

const pending = { ok: false, reason: "reconcile the pending interactive launch before retrying" } as const;

export interface InteractiveRoot {
  ref: SessionRef;
  firstTurn: string;
}

export interface PendingInteractiveLaunch {
  schemaVersion: 1;
  id: string;
  target: InteractiveTarget;
  observed?: InteractiveRoot;
}

export function interactiveFile(state: string, branch: string): string {
  return join(state, "interactive", createHash("sha256").update(branch).digest("hex") + ".json");
}

function token(value: unknown): value is string {
  return typeof value === "string" && value.trim() === value && terminalWord(value);
}

export function validTarget(value: unknown): value is InteractiveTarget {
  if (!isRecord(value) || !isRecord(value.installation)) return false;
  const { mode, spec, phase, group, branch, cwd, commit, installation } = value;
  const { source, root, skill, version, revision } = installation;
  if (!token(mode) || !token(spec) || !token(phase) || !token(group) || !isPrGroup(group)
    || !token(cwd) || !checkoutPath(cwd) || !token(commit) || !fullCommit(commit)
    || !token(root) || !checkoutPath(root) || skill !== join(root, "skills/spec/SKILL.md")
    || !token(version) || !token(revision) || !/^sha256:[0-9a-f]{64}$/.test(revision)
    || !isRecord(source) || !token(source.key) || (source.runtime !== "claude" && source.runtime !== "codex")) return false;
  const { prNumber, hold } = value;
  if (mode === "babysit" && (phase !== group || typeof hold !== "boolean"
    || typeof prNumber !== "number" || !Number.isSafeInteger(prNumber) || prNumber < 1)) return false;
  const parsed = interactiveSelection([mode, spec, phase, ...(hold === true ? ["hold"] : [])]);
  return parsed.ok && parsed.value.phase === phase && branch === prBranch(spec, group)
    && isDeepStrictEqual(value, { mode, spec, phase, group, branch, cwd, commit, ...(mode === "babysit" && { prNumber, hold }),
      installation: { root, skill, version, revision, source: { runtime: source.runtime, key: source.key } } });
}

export function validRoot(root: unknown, target: InteractiveTarget): root is InteractiveRoot {
  return isRecord(root) && isRecord(root.ref) && token(root.ref.id) && token(root.firstTurn)
    && isDeepStrictEqual(root, { ref: { id: root.ref.id, source: target.installation.source }, firstTurn: root.firstTurn });
}

function validRecord(value: unknown): value is PendingInteractiveLaunch {
  return isRecord(value) && value.schemaVersion === 1 && token(value.id)
    && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(value.id)
    && validTarget(value.target) && (value.observed === undefined || validRoot(value.observed, value.target))
    && Object.keys(value).every(key => ["schemaVersion", "id", "target", "observed"].includes(key));
}

function overlaps(target: InteractiveTarget, branch: string, path: string): boolean {
  return target.branch === branch || target.cwd === path || target.cwd.startsWith(path + sep) || path.startsWith(target.cwd + sep);
}

function conflicts(saved: InteractiveTarget, target: InteractiveTarget): boolean {
  return overlaps(saved, target.branch, target.cwd)
    || (saved.mode === "babysit" && target.mode === "babysit" && saved.prNumber === target.prNumber)
    || (saved.mode !== "babysit" && target.mode !== "babysit" && saved.spec === target.spec && samePhase(saved.phase, target.phase));
}

export function pendingInteractiveLaunches(state: string): Result<PendingInteractiveLaunch[]> {
  try {
    if (!lstatSync(state).isDirectory()) return pending;
    const dir = join(state, "interactive");
    const folder = lstatSync(dir, { throwIfNoEntry: false });
    if (!folder) return { ok: true, value: [] };
    if (!folder.isDirectory()) return pending;
    const records: PendingInteractiveLaunch[] = [];
    for (const file of readdirSync(dir, { withFileTypes: true })) {
      if (!file.isFile()) return pending;
      const path = join(dir, file.name);
      const text = readFileSync(path, "utf8");
      const record = parseJson(text);
      if (!validRecord(record) || text !== JSON.stringify(record) || path !== interactiveFile(state, record.target.branch)
        || records.some(r => r.id === record.id || conflicts(r.target, record.target)
          || (r.observed && record.observed && sameSession(r.observed.ref, record.observed.ref)))) return pending;
      records.push(record);
    }
    return { ok: true, value: records };
  } catch { return pending; }
}

export function verifyNoPendingLaunch(state: string, target: { branch: string; path: string }): Result<true> {
  try {
    const records = pendingInteractiveLaunches(state);
    const path = canonicalPath(target.path);
    if (!records.ok || records.value.some(r => overlaps(r.target, target.branch, path)
      || overlaps(r.target, target.branch, target.path))) return pending;
    return { ok: true, value: true };
  } catch { return pending; }
}

export function reserveInteractiveLaunch(
  state: string, target: InteractiveTarget, verifyLease: VerifyLease,
): Result<{ id: string; current: VerifyLease }> {
  try {
    const held = verifyLease();
    if (!held.ok) return held;
    const records = pendingInteractiveLaunches(state);
    if (!validTarget(target) || !records.ok || records.value.some(r => conflicts(r.target, target))) return pending;
    const dir = join(state, "interactive");
    mkdirSync(dir, { recursive: true });
    if (!lstatSync(dir).isDirectory()) return pending;
    const id = crypto.randomUUID();
    const file = interactiveFile(state, target.branch);
    const text = JSON.stringify({ schemaVersion: 1, id, target });
    if (!verifyLease().ok || !createExclusive(file, text, id)) return pending;
    const current: VerifyLease = () => {
      try {
        return verifyLease().ok && lstatSync(dir).isDirectory() && lstatSync(file).isFile()
          && readFileSync(file, "utf8") === text ? { ok: true, value: true } : pending;
      } catch { return pending; }
    };
    return { ok: true, value: { id, current } };
  } catch { return pending; }
}
