import { expect, test } from "bun:test";
import { join } from "node:path";
import { readFileSync, readdirSync, renameSync } from "node:fs";
import { reservationDocument } from "../crew/reservations-document";
import type { ObservedPr } from "../launch/interactive-pr";
import { notOpenedPrDoc } from "../plan/docs/pr-doc";
import { phaseDocPath, prDocPath } from "../plan/kinds";
import { supplyPr } from "./crew-joined-ports";
import { launch, restart, type Fixture } from "./crew-joined-refill-git";
import { unwrap } from "./crew-tick-fixture";
import { check, prView } from "./pr-factories";
import { phaseDoc, task } from "./record-factories";
import { runtimeSession } from "./runtime-claim-factories";
import { processFixture } from "./worker-process-fixture";

export function openGroup(f: Fixture) {
  const copy = f.workers.get("a")!;
  const doc = notOpenedPrDoc("alpha", "A");
  const head = copy.git("rev-parse", "HEAD");
  copy.git("push", "-q", "origin", "HEAD:refs/heads/" + doc.branch);
  const pr: ObservedPr = { ...prView({ headRefName: doc.branch, headRefOid: head, number: 13,
    checks: [check()], url: "https://github.com/acme/app/pull/13" }), checksHead: head,
    baseRefOid: copy.git("rev-parse", "main"), origin: copy.git("remote", "get-url", "origin"), crossRepository: false,
    labels: [], review: "none", deployment: "clear" };
  f.publish({
    ...Object.fromEntries(["1", "3"].map(id => [phaseDocPath("alpha", id), phaseDoc({ id, pr: "A",
      needs: id === "3" ? ["1"] : [], tasks: [task({ id: id + ".1", done: true, evidence: "built" })] })])),
    [prDocPath("alpha", "A")]: { ...doc, state: "open", number: pr.number, headRefOid: head },
  });
  supplyPr(f.crew, pr);
  return pr;
}

export function heldChecks(setup: () => Fixture) {
  test("joined held PR rejects substitutions before one acknowledged send", async () => {
    const f = setup();
    try { await acknowledged(f); }
    finally { f.repo.git("--git-dir", f.repo.origin, "update-ref", "-d", "refs/heads/feat/alpha-pr-a"); }
  }, 240000);

  test("joined held PR keeps a separate slot through lost reply and fresh command restart", async () => {
    const f = setup();
    try {
      const pr = openGroup(f);
      const { state, previous, frames, calls } = f.socket;
      const first = await launch(f);
      expect(first.reservation.target).toEqual({ kind: "execute", spec: "alpha", id: "2" });
      previous.set(state.workerId, { ...state });
      Object.assign(state, { workerId: "sitter", turn: "watch", input: undefined, name: null, lose: true });
      expect((await f.invoke()).ok).toBeFalse();
      expect(frames).toHaveLength(2);
      expect(f.delegation.reads).toBe(1);
      const rows = () => reservationDocument(readFileSync(f.file, "utf8"), f.crew.machine.native.common);
      const reservation = { target: { kind: "babysit", spec: "alpha", id: "A" }, slot: 1, cwd: state.worker,
        heldPr: { number: 13, head: pr.headRefOid, origin: pr.origin, base: "main", baseHead: pr.baseRefOid, deployGate: null } };
      expect(rows()).toMatchObject([{ state: "owned", handle: first }, { state: "outcome-unknown", reservation }]);
      const message = JSON.parse(frames[1]!).params.input[0].text;
      expect(JSON.parse(message.split("\n")[1])).toMatchObject({ request: "babysit alpha A hold", prNumber: 13, hold: true,
        commit: pr.headRefOid, branch: pr.headRefName, cwd: state.worker });
      const session = { source: first.session.source, id: state.workerId };
      f.snapshot.sessions = [...f.snapshot.sessions, runtimeSession(session, { cwd: state.worker, status: "busy" })];
      state.changed = true;
      expect((await restart(f, pr)).ok).toBeFalse();
      state.changed = false;
      expect(unwrap<string>(await restart(f, pr))).toContain("PR group A");
      expect(rows()).toMatchObject([{ state: "owned", handle: first }, { state: "owned", handle: { reservation, session, turn: "watch" } }]);
      const saved = readFileSync(f.file, "utf8");
      await verifyRestart(f, pr);
      expect(readFileSync(f.file, "utf8")).toBe(saved);
      expect(calls.filter(c => c === "thread/start")).toHaveLength(2);
      expect(calls).not.toContain("thread/resume");
      expect(frames).toHaveLength(2);
    } finally { f.repo.git("--git-dir", f.repo.origin, "update-ref", "-d", "refs/heads/feat/alpha-pr-a"); }
  }, 300000);
}

async function verifyRestart(f: Fixture, pr: ObservedPr) {
  const { state } = f.socket;
  state.changed = true;
  expect((await restart(f, pr)).ok).toBeFalse();
  state.changed = false;
  expect((await restart(f, { ...pr, number: 14 })).ok).toBeFalse();
  expect((await restart(f, { ...pr, checksHead: pr.baseRefOid })).ok).toBeFalse();
  pr.labels = ["hold-for-review"];
  expect(unwrap<string>(await restart(f, pr))).toContain("slot 1 held");
  state.report = "Merged #999";
  f.snapshot.sessions.at(-1)!.status = "idle";
  const row = reservationDocument(readFileSync(f.file, "utf8"), f.crew.machine.native.common)?.[1];
  if (row?.state !== "owned") throw Error("missing babysitter");
  const tree = processFixture(row.handle, "yielded");
  const processes = tree.capture();
  if (!processes) throw Error("missing process receipt");
  state.actions = [tree.item];
  const archives: string[] = [];
  f.crew.shutdown = { writerGeneration: f.generation, processes, async archive(request) {
    archives.push(request.id);
    return { ok: true, value: { ...request, outcome: "acknowledged" } };
  } };
  expect(unwrap(await f.invoke())).not.toContain("held for review at");
  tree.listing.stdout = tree.parent;
  pr.labels = [];
  expect(unwrap(await f.invoke())).not.toContain("held for review at");
  pr.labels = ["hold-for-review"];
  pr.reviewThreads = { total: 1, unresolved: 1, outdatedUnresolved: 0 };
  expect(unwrap(await f.invoke())).not.toContain("held for review at");
  delete pr.reviewThreads;
  expect(unwrap(await f.invoke())).toContain("PR #13 held for review at " + pr.headRefOid);
  expect(archives).toBeEmpty();
}

export function completedGroups(f: Fixture) {
  const pr = openGroup(f);
  const groupB = ["2", "4"].map(id => [phaseDocPath("alpha", id), phaseDoc({ id, pr: "B",
    needs: id === "4" ? ["2"] : [], tasks: [task({ id: id + ".1", done: true, evidence: "built" })] })]);
  f.publish(Object.fromEntries(groupB));
  return pr;
}

async function acknowledged(f: Fixture) {
  const pr = completedGroups(f);
  const { state, frames, calls } = f.socket;
  const initial = { ...pr };
  for (const change of [{ number: 14 }, { headRefOid: pr.baseRefOid }, { isDraft: true }, { crossRepository: true }]) {
    Object.assign(pr, change);
    expect((await f.invoke()).ok).toBeFalse();
    Object.assign(pr, initial);
  }
  const ref = "refs/heads/" + pr.headRefName;
  f.repo.git("--git-dir", f.repo.origin, "update-ref", ref, pr.baseRefOid);
  expect((await f.invoke()).ok).toBeFalse();
  f.repo.git("--git-dir", f.repo.origin, "update-ref", ref, pr.headRefOid);
  expect(calls).not.toContain("thread/start");
  expect(frames).toBeEmpty();
  f.socket.hooks.created = cwd => {
    f.snapshot.sessions = [f.self, runtimeSession({ source: f.self.ref.source, id: state.workerId }, { cwd, status: "idle" })];
  };
  expect(unwrap(await f.invoke())).toContain("PR group A");
  const saved = f.worker();
  if (saved?.state !== "owned") throw Error("no owned sitter");
  f.snapshot.sessions = [f.self, runtimeSession(saved.handle.session, { cwd: state.worker, status: "busy" })];
  expect(unwrap<string>(await restart(f, pr))).toContain("slot 1 held");
  const dir = join(f.crew.machine.native.common, "spec-board");
  const sent = readdirSync(dir).filter(file => file.endsWith(".sent"));
  expect(sent).toHaveLength(1);
  const path = join(dir, sent[0]!);
  renameSync(path, path + ".missing");
  try { expect((await f.invoke()).ok).toBeFalse(); }
  finally { renameSync(path + ".missing", path); }
  expect(f.worker()).toEqual(saved);
  expect(frames).toHaveLength(1);
  expect(calls.filter(c => c === "thread/start")).toHaveLength(1);
}
