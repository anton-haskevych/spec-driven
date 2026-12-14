import { expect } from "bun:test";
import { rmSync } from "node:fs";
import { join } from "node:path";
import { gitAt } from "../core/git";
import type { Runner } from "../core/run";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import { validateRecordDoc } from "../plan/kinds";
import { RECORD_REF } from "../record/layout";
import { gitRecordPort } from "../record/ref";
import { writeRecord } from "../record/write";
import { CLAUDE_CODE_SOURCE, readSessionDoc, sessionDocPath, type SessionDoc } from "../sessions/session-doc";
import type { TestRepo } from "./git-repo";
import { claimDocument } from "./runtime-claim-factories";

export async function boardEndChecks(repo: TestRepo, runner: Runner, sessionId: string, end: () => Promise<{ ok: boolean }>) {
  const git = gitAt(repo.dir, runner);
  const port = gitRecordPort(git);
  if (!port) throw Error("missing board");
  const remote = (...args: string[]) => repo.git("--git-dir", repo.origin, ...args);
  const tip = () => remote("rev-parse", RECORD_REF);
  const ref = { source: LOCAL_CODEX, id: sessionId };
  const ownPath = sessionDocPath(ref);
  const original = readSessionDoc(JSON.parse(remote("show", RECORD_REF + ":" + ownPath))).doc;
  if (!original) throw Error("missing successful plan stamp");
  const write = async (doc: SessionDoc) => {
    const result = await writeRecord(port, () => ({
      ops: [{ op: "replace", path: sessionDocPath(doc.ref), doc }],
    }), { validate: validateRecordDoc });
    if (result.kind !== "landed") throw Error(result.kind);
  };
  const before = tip();
  const local = (name: string) => join(".git/spec-board", name);
  for (const [path, text] of [
    [local("outbox/1.json"), "{}"],
    [local("claims/alpha#1.json"), JSON.stringify(claimDocument({ ref, workspace: repo.dir }).record)],
  ] as const) {
    repo.write(path, text);
    expect((await end()).ok).toBeFalse();
    expect(tip()).toBe(before);
    rmSync(join(repo.dir, path));
  }
  const peer = { ...original, host: "peer.example", ref: { ...ref, source: CLAUDE_CODE_SOURCE } };
  await write(peer);
  const peerPath = sessionDocPath(peer.ref);
  const peerVersion = remote("rev-parse", RECORD_REF + ":" + peerPath);
  const previous = tip();
  const result = await end();
  expect(result).toMatchObject({ ok: true, value: { kind: "ended", actor: { ref }, sha: tip() } });
  expect(remote("diff", "--name-status", previous, tip())).toBe("D\t" + ownPath);
  expect(remote("rev-parse", RECORD_REF + ":" + peerPath)).toBe(peerVersion);
  const closed = tip();
  expect((await end()).ok).toBeFalse();
  expect(tip()).toBe(closed);
  return () => write(original);
}
