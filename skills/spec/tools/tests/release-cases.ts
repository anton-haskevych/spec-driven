import assert from "node:assert/strict";
import { expect } from "bun:test";
import { existsSync, readFileSync, unlinkSync } from "node:fs";
import { join, relative } from "node:path";
import { decodeRemoteClaimDocument } from "../claims/remote-documents";
import { claimRef } from "../claims/remote-payload";
import { RECORD_REF } from "../record/layout";
import { outboxDir } from "../record/outbox";
import { sessionDocPath } from "../sessions/session-doc";
import { runtimeSession } from "./runtime-claim-factories";
import { claimPath } from "./claims-managed-fixture";
import type { TestRepo } from "./git-repo";
import type { Fixture } from "./phase-publication-git";

const ref = claimRef("alpha", "1");

export async function checkPhaseRelease(repo: TestRepo, c: Fixture, policy: string, held: string[], board?: string) {
  const { f, run, remote, attempts, releases, mode } = c;
  const queued = join(outboxDir(f.native.common), "late.json");
  if (policy === "branch") await changedWorkspace(repo, c, () => run());
  if (policy === "main") mode.afterRelease = () => repo.write(relative(f.cwd, queued), "unknown");
  if (policy === "joined") mode.release = "lost";
  const sent = await run();
  const count = attempts.length;
  if (board) {
    expect(sent.ok).toBeFalse();
    await interrupted(repo, c, held, board);
  } else if (policy === "main") {
    expect(sent.ok).toBeFalse();
    expect(existsSync(queued)).toBeTrue();
    expect(readFileSync(join(f.cwd, claimPath), "utf8")).toBe(held[1]!);
    expect((await run("queued")).ok).toBeFalse();
    unlinkSync(queued);
  } else assert(sent.ok && sent.value.kind === "closed", JSON.stringify({ sent, releases }));
  expect(await run("again")).toMatchObject({ ok: true, value: { kind: "closed" } });
  expect(repo.git("ls-remote", "origin", ref)).toBe("");
  expect(existsSync(join(f.cwd, claimPath))).toBeFalse();
  expect(readFileSync(join(f.cwd, "src/work.ts"), "utf8")).toBe("new work");
  expect(releases).toHaveLength(1);
  expect(readFileSync(f.file + ".handoff.released", "utf8")).toMatch(/^[a-f0-9]{64}$/);
  expect(releases[0]).toContain("--force-with-lease=" + ref + ":" + held[0]);
  if (board) {
    expect(releases[0]).toContain("--atomic");
    expect(releases[0]).toContain("--force-with-lease=" + RECORD_REF + ":" + board);
    expect(remote(RECORD_REF + "^")).toBe(board);
    expect(repo.git("--git-dir", repo.origin, "diff", "--name-status", board, RECORD_REF)).toBe("D\t" + sessionDocPath(f.native.own));
  }
  expect(attempts).toHaveLength(count);
}

async function interrupted(repo: TestRepo, c: Fixture, held: string[], board: string) {
  const { f, remote, run } = c;
  expect(existsSync(f.file + ".handoff.released")).toBeFalse();
  const child = remote(RECORD_REF);
  const mutate = (...args: string[]) => repo.git("--git-dir", repo.origin, ...args);
  const other = mutate("commit-tree", remote(child + "^{tree}"), "-p", board, "-m", "different");
  mutate("update-ref", RECORD_REF, other, child);
  expect((await run("wrong-child")).ok).toBeFalse();
  mutate("update-ref", RECORD_REF, child, other);
  const old = held[0]!;
  const original = decodeRemoteClaimDocument(mutate("show", "-s", "--format=%B", old), old);
  assert(original.ok);
  const next = { ...original.value.document.record, claimGeneration: crypto.randomUUID(), ref: { ...f.native.own, id: "successor" } };
  const successor = mutate("commit-tree", remote(old + "^{tree}"), "-m", JSON.stringify(next));
  expect(decodeRemoteClaimDocument(JSON.stringify(next), successor).ok).toBeTrue();
  mutate("update-ref", ref, successor);
  expect((await run("successor")).ok).toBeFalse();
  expect(remote(ref)).toBe(successor);
  mutate("update-ref", "-d", ref, successor);
  const queued = join(outboxDir(f.native.common), "late.json");
  repo.write(relative(f.cwd, queued), "unknown");
  expect((await run("queued")).ok).toBeFalse();
  unlinkSync(queued);
  expect(readFileSync(join(f.cwd, claimPath), "utf8")).toBe(held[1]!);
  expect(await run("recover")).toMatchObject({ ok: true, value: { kind: "closed" } });
}

async function changedWorkspace(repo: TestRepo, c: Fixture, confirm: () => ReturnType<Fixture["run"]>) {
  const { f } = c;
  const sessions = f.native.initial.sessions;
  const before = c.claim();
  f.native.initial.sessions = [...sessions, runtimeSession({ ...f.native.own, id: "another" }, { cwd: f.cwd, status: "busy" })];
  expect((await confirm()).ok).toBeFalse();
  f.native.initial.sessions = sessions;
  repo.write("src/late", "busy");
  expect((await confirm()).ok).toBeFalse();
  expect(readFileSync(join(f.cwd, "src/late"), "utf8")).toBe("busy");
  unlinkSync(join(f.cwd, "src/late"));
  const branch = "refs/heads/" + f.target.branch;
  const change = (sha: string) => repo.git("--git-dir", repo.origin, "update-ref", branch, sha);
  change(c.remote("main"));
  expect((await confirm()).ok).toBeFalse();
  change(f.target.head);
  expect(c.claim()).toEqual(before);
  expect(c.releases).toBeEmpty();
}
