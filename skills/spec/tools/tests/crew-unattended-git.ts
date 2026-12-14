import { expect, test } from "bun:test";
import { completedGroups } from "./crew-joined-held-git";
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { recordedClose, type RecordedClose } from "./crew-pr-recording";
import { unwrap } from "./crew-tick-fixture";
import { questionDoc } from "./record-factories";
import { questionDocPath } from "../plan/kinds";
import { RECORD_REF } from "../record/layout";
import { launch, restart, type Fixture } from "./crew-joined-refill-git";

export function unattendedChecks(setup: () => Fixture) {
  holdChecks(setup);
  test("unattended auto watches the exact PR without another reply", async () => {
    const f = setup();
    const pr = completedGroups(f);
    const recording = session(f);
    const handle = await launch(f);
    expect(f.socket.frames).toHaveLength(1);
    const message = JSON.parse(f.socket.frames[0]!).params.input[0].text;
    expect(JSON.parse(message.split("\n")[1])).toMatchObject({ request: "babysit alpha A", prNumber: 13,
      hold: false, commit: pr.headRefOid, branch: pr.headRefName, cwd: handle.reservation.cwd });
    expect(handle.reservation.heldPr).toMatchObject({ head: pr.headRefOid, deployGate: "publish", auto: "squash" });
    const report = recordedClose(f.crew, Object.assign(recording, { handle }));
    Object.assign(f.socket.state, report);
    const again = async () => unwrap<string>(await restart(f, pr, recording));
    expect(await again()).toContain("approval");
    pr.review = "approved";
    pr.reviewedHead = pr.headRefOid;
    pr.reviewThreads = { total: 1, unresolved: 1, outdatedUnresolved: 1 };
    expect(await again()).toContain("review");
    pr.reviewThreads = { total: 1, unresolved: 0, outdatedUnresolved: 0 };
    pr.labels = ["hold-for-review"];
    expect(await again()).toContain("hold-for-review");
    pr.labels = [];
    expect(await restart(f, { ...pr, headRefOid: pr.baseRefOid }, recording)).toMatchObject({ ok: true, value: expect.stringContaining("head") });
    expect(unwrap<string>(await restart(f, { ...pr, checksHead: pr.baseRefOid }, recording))).toContain("checks");
    f.socket.state.report = "Merged #999";
    expect(await again()).toContain("handoff");
    f.socket.state.report = report.report;
    expect(existsSync(recording.file)).toBeFalse();
    const before = f.repo.git("ls-remote", "origin", RECORD_REF);
    expect(await again()).toContain("reconcile");
    expect(await again()).toContain("reconcile");
    const calls = () => readCalls(recording);
    expect(calls()).toEqual([{ handle, branch: pr.headRefName, url: pr.url }]);
    await landed(f, { pr, recording, again, calls });
    expect(f.repo.git("ls-remote", "origin", RECORD_REF)).toBe(before);
    expect(f.socket.frames).toHaveLength(1);
  }, 420000);
}

async function landed(f: Fixture, { pr, recording, again, calls }: {
  pr: ReturnType<typeof completedGroups>; recording: RecordedClose; again(): Promise<string>; calls(): object[];
}) {
  const origin = (...args: string[]) => f.repo.git("--git-dir", f.repo.origin, ...args);
  const base = pr.baseRefOid;
  const tree = origin("rev-parse", pr.headRefOid + "^{tree}");
  const mergeCommit = origin("commit-tree", tree, "-p", base, "-m", "Squashed fixture");
  origin("update-ref", "refs/heads/main", mergeCommit, base);
  Object.assign(pr, { state: "MERGED", mergeCommit, baseRefOid: mergeCommit });
  recording.receipt = { handle: recording.handle!, branch: pr.headRefName, url: pr.url, method: "squash", mergeCommit: base };
  expect(await again()).toContain("reconcile");
  recording.receipt.mergeCommit = mergeCommit;
  recording.deployment = { gate: "publish", mergeCommit, status: "pending" };
  expect(await again()).toContain("deploy publish");
  recording.deployment = { gate: "publish", mergeCommit: base, status: "live" };
  expect(await again()).toContain("deploy publish");
  expect(calls()).toHaveLength(1);
  expect(f.worker()).toMatchObject({ state: "owned" });
  recording.deployment.mergeCommit = mergeCommit;
  expect(await again()).toContain("closed " + mergeCommit);
  expect(existsSync(f.file)).toBeFalse();
  const dir = join(f.crew.machine.native.common, "spec-board");
  const closed = readdirSync(dir).filter(name => name.endsWith(".closed"));
  expect(closed).toHaveLength(1);
  expect(JSON.parse(readFileSync(join(dir, closed[0]!), "utf8")).result).toMatchObject({ head: mergeCommit,
    receipt: { handle: recording.handle, action: "archive", outcome: "acknowledged" } });
  f.snapshot.sessions = [f.self];
  await restart(f, pr, recording);
  expect(calls()).toHaveLength(2);
  expect(calls()[1]).toMatchObject({ action: "archive", handle: recording.handle });
}

function session(f: Fixture): RecordedClose {
  writeFileSync(join(f.repo.origin, "spec-driven-worker-trial"), f.generation);
  return { file: join(f.repo.root, f.generation + ".calls"), generation: f.generation };
}

function readCalls(recording: RecordedClose) {
  return readFileSync(recording.file, "utf8").trim().split("\n").map(line => JSON.parse(line));
}

function holdChecks(setup: () => Fixture) {
  test("unattended explicit hold survives approval and archives only the labelled review", async () => {
    const f = setup();
    f.socket.state.request = "oversee-crew alpha hold";
    const pr = completedGroups(f);
    const recording = session(f);
    const handle = await launch(f);
    expect(handle.reservation.heldPr?.auto).toBeUndefined();
    Object.assign(f.socket.state, recordedClose(f.crew, Object.assign(recording, { handle })));
    Object.assign(pr, { review: "approved", reviewedHead: pr.headRefOid, reviewThreads: { total: 1, unresolved: 0, outdatedUnresolved: 0 } });
    const again = async () => unwrap<string>(await restart(f, pr, recording));
    expect(await again()).toContain("held");
    expect(existsSync(recording.file)).toBeFalse();
    pr.labels = ["hold-for-review"];
    expect(await again()).toContain("held for review at " + pr.headRefOid);
    expect(existsSync(f.file)).toBeFalse();
    // An archive reply can arrive before the roster stops listing the old worker.
    expect((await restart(f, pr, recording)).ok).toBeFalse();
    f.snapshot.sessions = [f.self];
    expect(await again()).toContain("hold-for-review");
    expect(readCalls(recording)).toEqual([expect.objectContaining({ action: "archive", handle })]);
    expect(f.socket.frames).toHaveLength(1);
  }, 240000);

  test("unattended approved PR retains an unanswered group question after restart", async () => {
    const f = setup();
    const pr = completedGroups(f);
    const recording = session(f);
    const handle = await launch(f);
    Object.assign(f.socket.state, recordedClose(f.crew, Object.assign(recording, { handle })));
    Object.assign(pr, { review: "approved", reviewedHead: pr.headRefOid, reviewThreads: { total: 0, unresolved: 0, outdatedUnresolved: 0 } });
    const path = questionDocPath("alpha", "q1");
    f.publish({ [path]: questionDoc({ about: "alpha#1", question: "Which destination?" }) });
    expect(unwrap<string>(await restart(f, pr, recording))).toContain("unanswered question");
    expect(existsSync(recording.file)).toBeFalse();
    expect(f.worker()).toEqual({ state: "owned", handle });
    expect(f.socket.frames).toHaveLength(1);
  }, 180000);
}
