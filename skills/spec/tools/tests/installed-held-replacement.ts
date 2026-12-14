import { expect } from "bun:test";
import { appendFileSync, cpSync, lstatSync, readFileSync, readdirSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { inspectCandidate } from "../runtime/codex/candidate";
import { claimPath } from "./claims-managed-fixture";

interface Replacement {
  cwd: string;
  claude: string;
  codex: string;
  bin: string;
  revision: string;
  refs(): string;
  sends(): string[];
  refuse(revision: string): Promise<Record<string, unknown>>;
  differentSession(): Promise<void>;
}

export async function replaceHeldPair(host: Replacement) {
  const { cwd, claude, codex, revision, bin } = host;
  const state = join(cwd, ".git/spec-board");
  const mirror = join(cwd, claimPath);
  const original = readFileSync(mirror, "utf8");
  const before = host.refs();
  const pushes = host.sends();
  const evidence = () => readdirSync(state).filter(name => name.startsWith("entry-") || name === "writer-floor.json").sort()
    .map(name => [name, readFileSync(join(state, name), "utf8")]);
  const saved = evidence();
  const retained = () => {
    expect(host.refs()).toBe(before);
    expect(host.sends()).toEqual(pushes);
    expect(readFileSync(mirror, "utf8")).toBe(original);
    expect(evidence()).toEqual(saved);
  };
  const originalPair = [inspectCandidate(claude), inspectCandidate(codex)];
  const identity = () => [claude, codex].map(dir => lstatSync(dir, { bigint: true }).ino);
  const inodes = identity();
  const cli = join(bin, "claude");
  const listing = readFileSync(cli, "utf8");
  const relocated = claude + "-relocated";
  renameSync(claude, relocated);
  writeFileSync(cli, listing.replace(claude, relocated));
  const moved = await host.refuse(revision);
  expect(moved.status).toBe("reconcile");
  expect(moved.reason).toContain("One package moved");
  retained();

  const backup = codex + "-original";
  renameSync(codex, backup);
  for (const dir of [codex, claude]) {
    cpSync(backup, dir, { recursive: true });
    appendFileSync(join(dir, "skills/spec/native-review.md"), "\nTrial replacement contents.\n");
  }
  writeFileSync(cli, listing);
  const replacement = inspectCandidate(codex);
  if (!replacement.ok) throw Error(replacement.reason);
  expect(replacement.value.revision).not.toBe(revision);
  const changed = await host.refuse(replacement.value.revision);
  expect(changed.status).toBe("reconcile");
  expect(changed.reason).toContain("installed packages differ");
  for (const refusal of [moved, changed]) {
    expect(refusal.reason).toContain("Do not resend");
    expect(refusal.reason).toContain("writer-floor.json");
    expect(refusal.reason).toContain("original Codex session");
    expect(refusal.reason).toContain("handoff alpha 1");
  }
  retained();

  for (const [dir, source] of [[claude, relocated], [codex, backup]] as const) {
    renameSync(dir, dir + "-incompatible");
    cpSync(source, dir, { recursive: true });
  }
  for (const [index, id] of identity().entries()) expect(id).not.toBe(inodes[index]);
  expect([inspectCandidate(claude), inspectCandidate(codex)]).toEqual(originalPair);
  await host.differentSession();
  retained();
  return () => expect(evidence()).toEqual(saved);
}
