import { expect } from "bun:test";
import { readFileSync, realpathSync } from "node:fs";
import { hostname } from "node:os";
import { join } from "node:path";
import { cardDocPath, sourceDocPath } from "../cards/paths";
import { claimOriginKey } from "../claims/managed-store";
import { managedBoard, type ManagedBoardDeps } from "../commands/managed-board";
import { gitAt } from "../core/git";
import { systemGitSeams } from "../core/git-seams";
import type { Runner } from "../core/run";
import { blobVersion } from "../record/document";
import { RECORD_REF } from "../record/layout";
import { listOutbox, outboxDir } from "../record/outbox";
import type { SessionRef } from "../runtime/sessions";
import { legacyClaudeRef } from "../sessions/own";
import { sessionDocPath } from "../sessions/session-doc";
import type { TestRepo } from "./git-repo";
import { sourceDoc } from "./record-factories";
import { claimant, runtimeSession } from "./runtime-claim-factories";

const claude = legacyClaudeRef(claimant.id);
const host = hostname();
const root = realpathSync(join(import.meta.dir, "../../../.."));
const candidate = { root, version: "test", revision: "sha256:" + "a".repeat(64) };
const installations = [claude, claimant].map(({ source }) => ({ source, candidate }));
const generation = crypto.randomUUID();

export async function managedCardsRemote(repo: TestRepo, runner: Runner) {
  const dir = realpathSync(repo.dir);
  const git = gitAt(dir, runner);
  const origin = claimOriginKey(git);
  if (!origin.ok) throw Error(origin.reason);
  repo.write(".git/spec-board/writer-floor.json", JSON.stringify({ schemaVersion: 1, generation, installations, originKey: origin.value }));
  const deps = (own: SessionRef): ManagedBoardDeps => ({
    runner, now: () => new Date("2026-12-11T12:00:00Z"), own, installations,
    env: own === claude ? { CLAUDE_CODE_SESSION_ID: own.id } : { CODEX_THREAD_ID: own.id },
    readClaudeInitiator: () => ({ ok: true, value: { binding: claude } }),
    inspectCandidate: () => ({ ok: true, value: candidate }),
    refreshSessions: async () => ({ ok: true, value: {
      sessions: [claimant, claude].map((ref) => runtimeSession(ref, { cwd: dir })),
      coverage: installations.map(({ source }) => ({ state: "complete", source })),
    } }),
  });
  const remote = (...args: string[]) => repo.git("--git-dir", repo.origin, ...args);
  const doc = (path: string) => JSON.parse(remote("show", RECORD_REF + ":" + path));
  const tip = () => remote("rev-parse", RECORD_REF);
  const file = "docs/specs/_backlog/events.md";
  const text = "---\ntitle: Events\ntags: [schedule]\npriority: p2\n---\nKeep all events.\n";
  repo.write(file, text);
  repo.write("docs/specs/calendar/CLAUDE.md", "---\nstatus: prep\n---\n# Calendar\n");
  const imported = { action: "card-import", slug: "events", generation, backlogVersion: blobVersion(text), covers: ["calendar"] } as const;
  expect((await managedBoard(dir, { ...imported, generation: crypto.randomUUID() }, deps(claimant))).ok).toBeFalse();
  expect(await managedBoard(dir, imported, deps(claimant))).toMatchObject({ ok: true, value: { kind: "landed" } });
  expect(doc(cardDocPath("c1"))).toMatchObject({ title: "Events", tags: ["schedule"], coveredBy: ["calendar"], priority: "p2" });
  expect(doc(sourceDocPath("c1", "a"))).toMatchObject({ role: "origin", quote: "Keep all events.", ref: file, actor: { ref: claimant, host } });
  expect(readFileSync(join(dir, file), "utf8")).toBe(text);
  const initial = tip();
  expect((await managedBoard(dir, imported, deps(claude))).ok).toBeFalse();
  expect(tip()).toBe(initial);

  const cardVersion = remote("rev-parse", RECORD_REF + ":" + cardDocPath("c1"));
  const source = sourceDoc({ card: "c1", role: "evidence" });
  const add = { action: "card-source", generation, cardVersion, source } as const;
  const ports = systemGitSeams.recordPorts(git);
  if (!ports) throw Error("missing origin");
  const offline: ManagedBoardDeps = { ...deps(claimant), seams: { recordPorts: () => ({
    ...ports, port: { ...ports.port, fetchTip: () => ({ kind: "offline", reason: "unavailable" }) },
  }) } };
  expect(await managedBoard(dir, add, offline)).toMatchObject({ ok: true, value: { kind: "queued", pending: 1 } });
  const sync = { action: "sync", generation } as const;
  expect(await managedBoard(dir, sync, deps(claude))).toMatchObject({ ok: true, value: { kind: "synced" } });
  expect(doc(sourceDocPath("c1", "b"))).toEqual({ ...source, actor: { ref: claimant, host } });
  expect(remote("ls-tree", "-r", "--name-only", RECORD_REF, "sessions")).toBe(sessionDocPath(claimant));
  expect((await managedBoard(dir, add, deps(claude))).ok).toBeFalse();

  const another = { ...source, quote: "Visible now" };
  const lost: ManagedBoardDeps = { ...deps(claude), seams: { recordPorts: () => ({
    ...ports, port: { ...ports.port, push(commit, lease) {
      expect(ports.port.push(commit, lease)).toEqual({ kind: "pushed" });
      return { kind: "offline", reason: "response lost" };
    } },
  }) } };
  expect(await managedBoard(dir, { ...add, source: another }, lost)).toMatchObject({ ok: true, value: { kind: "queued", pending: 1 } });
  const landed = tip();
  const pending = () => listOutbox(outboxDir(join(dir, ".git")), [claimant.source, claude.source]);
  expect(pending()[0]).toMatchObject({ actor: { ref: claude, host }, attempt: { commit: landed } });
  expect(await managedBoard(dir, sync, deps(claimant))).toMatchObject({ ok: true, value: { kind: "synced", sha: landed } });
  expect(tip()).toBe(landed);
  expect(pending()).toEqual([]);
  expect(doc(sourceDocPath("c1", "c"))).toEqual({ ...another, actor: { ref: claude, host } });
  expect(doc(sessionDocPath(claude))).toMatchObject({ ref: claude, host });
}
