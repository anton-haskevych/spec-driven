import { expect } from "bun:test";
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { interactiveFile, reserveInteractiveLaunch } from "../launch/managed-terminal-state";
import { HeldReceiver } from "../runtime/codex/held-receiver";
import { initialWriterProject } from "../runtime/codex/writer-project";
import { CLAUDE_CODE_SOURCE } from "../sessions/own";
import type { interactivePrFixture } from "./interactive-pr-fixture";

type Fixture = ReturnType<typeof interactivePrFixture>;

function occupancy(f: Fixture) {
  const { project } = f.repo;
  const { own } = f.ports.workspace;
  const common = join(project, ".git");
  const initial = { sessions: f.sessions, coverage: [own.source, CLAUDE_CODE_SOURCE].map(source =>
    ({ source, state: "complete" as const })) };
  const holder = { host: "fixture", user: "spec-tests" };
  const live = { snapshot: initial, startDirs: new Map<string, string>(), claudeProcesses: new Map() };
  const readers = {
    initial, own, common, holder, initialClaudeProcesses: live.claudeProcesses,
    async refreshSessions() { return { ok: true, value: initial } as const; },
    async refreshWorkspace() { return { ok: true, value: live } as const; },
  };
  const held = { spec: "alpha", phase: "A", text: f.command.join(" ") };
  const receiver = () => HeldReceiver.read({ held }, readers);
  const inventory = (proof?: HeldReceiver) => initialWriterProject(project, readers, f.records.runner, proof);
  return { receiver, inventory, readers, held, state: join(common, "spec-board") };
}

export async function checkHeldReceiver(f: Fixture) {
  expect(await f.reply()).toMatchObject({ acknowledged: true });
  f.prepareReceiver();
  const { receiver, inventory, state, held, readers } = occupancy(f);
  expect(await receiver()).toBeUndefined();
  expect(await f.run("receive")).toMatchObject({ ok: true, value: { kind: "witnessed" } });
  const proof = await receiver();
  if (!proof) throw Error("witnessed receiver missing");
  const { id, target } = proof.attempt;
  const file = interactiveFile(state, target.branch);
  const original = readFileSync(file, "utf8");
  expect((await inventory()).ok).toBeFalse();
  expect(await inventory(proof)).toMatchObject({ ok: true, value: { localJobs: [proof.root.ref] } });
  expect(await HeldReceiver.read({ held: { ...held, phase: "B", text: "launch babysit alpha B hold" } }, readers)).toBeUndefined();
  const ticket = join(state, "launch-delivery-" + id + ".json");
  const bytes = readFileSync(ticket, "utf8");
  const swapped = bytes.replace('"threadId":"fresh"', '"threadId":"other"');
  expect(swapped).not.toBe(bytes);
  writeFileSync(ticket, swapped);
  try {
    expect(await receiver()).toBeUndefined();
    expect((await inventory(proof)).ok).toBeFalse();
  } finally { writeFileSync(ticket, bytes); }
  f.idle.cwd = f.repo.project;
  expect((await inventory(proof)).ok).toBeFalse();
  f.idle.cwd = target.cwd;
  f.idle.status = "idle";
  expect(await receiver()).toBeUndefined();
  f.idle.status = "busy";
  for (const kind of ["delivery", "witness"]) {
    const path = join(state, "launch-" + kind + "-" + id + ".json");
    renameSync(path, path + ".saved");
    try {
      expect(await receiver()).toBeUndefined();
      expect((await inventory(proof)).ok).toBeFalse();
    } finally { renameSync(path + ".saved", path); }
  }
  const prune = join(state, "prune/pending");
  mkdirSync(join(state, "prune"), { recursive: true });
  writeFileSync(prune, "pending");
  expect((await inventory(proof)).ok).toBeFalse();
  rmSync(prune);
  if (target.mode !== "babysit") throw Error("expected babysitter");
  const other = { ...target, prNumber: 876, group: "B", phase: "B", branch: "feat/alpha-pr-b", cwd: f.repo.path + "-b" };
  expect(reserveInteractiveLaunch(state, other, () => ({ ok: true, value: true })).ok).toBeTrue();
  expect(await receiver()).toBeUndefined();
  expect((await inventory(proof)).ok).toBeFalse();
  expect(readFileSync(file, "utf8")).toBe(original);
  expect(f.turns()).toHaveLength(1);
}
