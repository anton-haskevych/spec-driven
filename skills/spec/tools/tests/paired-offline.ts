import { expect } from "bun:test";
import { readFileSync, writeFileSync } from "node:fs";
import { readRecordCopy } from "../record/mirror";
import { reconcileAttempt } from "../record/replay";
import type { Runner } from "../core/run";
import type { TestRepo, WorkingCopy } from "./git-repo";
import { offlineFixture } from "./paired-offline-fixture";

type Fixture = Awaited<ReturnType<typeof offlineFixture>>;
type Participant = Fixture["claude"];

async function replay(f: Fixture, repo: TestRepo, writer: Participant, peer: Participant) {
  const { common, generation, spec, path, activity, queue, tip, fresh, remote } = f;
  const claude = writer === f.claude;
  const intent = claude ? { spec, key: "owner", value: "Alex" } as const : { spec, key: "ship", value: "auto" } as const;
  const before = tip();
  const { pending, attempt, file } = await writer.enqueue({ intent, prior: null });
  const sends = activity.sends;
  const original = readFileSync(file, "utf8");
  const prior = fresh(repo);
  expect(prior.pending).toBe(1);
  expect(prior.fields?.[intent.key]).toBeUndefined();
  expect(fresh().pending).toBe(0);
  expect(await peer.maintain({ action: "status", generation, tip: before })).toMatchObject({
    ok: true, value: { kind: "status", pending: 1, sha: before },
  });
  const stable = () => {
    expect(activity.sends).toBe(sends);
    expect(readFileSync(file, "utf8")).toBe(original);
  };
  let competed = false;
  const raced = await peer.sync(before, async () => {
    await f.advance({ spec, key: "status", expected: claude ? "active" : "paused", value: claude ? "paused" : "active" });
    competed = true;
  });
  expect(competed).toBeTrue();
  expect(raced.ok).toBeFalse();
  const moved = tip();
  expect(moved).not.toBe(before);
  expect((await peer.sync(before)).ok).toBeFalse();
  stable();

  const forged = JSON.stringify({ ...pending, actor: peer.actor });
  const replaced = await peer.sync(moved, async () => writeFileSync(file, forged));
  expect(replaced.ok).toBeFalse();
  expect(readFileSync(file, "utf8")).toBe(forged);
  expect((await peer.sync(moved)).ok).toBeFalse();
  expect(readFileSync(file, "utf8")).toBe(forged);
  expect(tip()).toBe(moved);
  writeFileSync(file, original);
  stable();

  const next = await peer.sync(moved);
  if (!next.ok) throw Error(next.reason);
  const landed = tip();
  expect(next).toMatchObject({ attemptedBy: peer.actor, value: { kind: "synced", sha: landed, pending: 0 } });
  expect(activity.sends).toBe(sends + 1);
  expect(queue()).toBeEmpty();
  expect(remote("rev-parse", landed + "^")).toBe(moved);
  expect(remote("diff", "--name-only", moved, landed)).toBe(path);
  expect(readRecordCopy(common, new Date())?.tip).toBe(landed);
  const current = fresh();
  expect(current.fields).toMatchObject({ status: claude ? "paused" : "active", [intent.key]: intent.value });
  expect(current.view.doc(path)).toMatchObject({ future: { preserve: true } });
  for (const actor of [writer, peer]) {
    expect(current.view.doc(actor.stamp)).toMatchObject({ ...actor.actor, spec, mode: "execute" });
    expect(current.view.version(actor.stamp)).toBe(prior.view.version(actor.stamp));
  }
  const accepted = { nonce: attempt.nonce, commit: landed, previous: [attempt.commit] };
  // Only the writer has the first, unpushed commit. The other clone cannot
  // attest this chain from the landed retry alone.
  expect(reconcileAttempt(f.peerPort, current.view.tip, pending, accepted)).toMatchObject({ kind: "failed" });
  expect(reconcileAttempt(f.localPort, current.view.tip, pending, accepted)).toEqual({ unchanged: true });
  expect(reconcileAttempt(f.localPort, current.view.tip, { ...pending, actor: peer.actor }, accepted)).toMatchObject({ kind: "failed" });
  expect(current.view.version(path)).toBe((await peer.notice()).specVersion);
  expect(tip()).toBe(landed);
}

async function conflict(f: Fixture) {
  const { claude, codex, activity, tip, queue, spec, generation, fresh } = f;
  const { pending, attempt } = await claude.enqueue({ prior: "Alex", intent: { spec, key: "owner", value: "Taylor" } });
  const current = await f.advance({ spec, key: "owner", expected: "Alex", value: "Peer" });
  const sends = activity.sends;
  const result = await codex.sync(current);
  expect(result).toMatchObject({ ok: false, attemptedBy: codex.actor, reason: expect.stringContaining("not shared yet") });
  const refused = queue();
  expect(refused).toMatchObject([{ ...pending, attempt, actor: claude.actor, refused: expect.stringContaining("changed since") }]);
  const status = { action: "status", generation, tip: current } as const;
  expect(await claude.maintain(status)).toMatchObject({
    ok: true, value: { kind: "status", sha: current, pending: 1, line: expect.stringContaining("#" + pending.n + " refused:") },
  });
  expect(await codex.maintain(status)).toMatchObject({
    ok: true, value: { kind: "status", sha: current, pending: 1, line: expect.not.stringContaining("refused:") },
  });
  expect((await codex.maintain({ action: "drop", tip: current, generation, n: pending.n })).ok).toBeFalse();
  expect((await claude.sync(current)).ok).toBeFalse();
  expect(queue()).toEqual(refused);
  expect(tip()).toBe(current);
  expect(activity.sends).toBe(sends);
  expect(fresh().fields).toMatchObject({ owner: "Peer", ship: "auto", status: "active" });
}

export async function pairedOffline(repo: TestRepo, peer: WorkingCopy, runner: Runner) {
  const f = await offlineFixture(repo, peer, runner);
  const main = f.remote("rev-parse", "main");
  expect(f.claude.actor.ref.id).toBe(f.codex.actor.ref.id);
  expect(f.claude.stamp).not.toBe(f.codex.stamp);
  await replay(f, repo, f.claude, f.codex);
  await replay(f, repo, f.codex, f.claude);
  await conflict(f);
  expect(f.remote("rev-parse", "main")).toBe(main);
  expect(repo.git("status", "--porcelain")).toBe("");
  expect(peer.git("status", "--porcelain")).toBe("");
}
