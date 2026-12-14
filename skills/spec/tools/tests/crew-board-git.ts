import { expect, test } from "bun:test";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { reservationDocument } from "../crew/reservations-document";
import { notOpenedPrDoc } from "../plan/docs/pr-doc";
import { prDocPath, questionDocPath } from "../plan/kinds";
import { RECORD_LAYOUT, RECORD_REF } from "../record/layout";
import { decisions, restart, type Fixture } from "./crew-joined-refill-git";
import { unwrap } from "./crew-tick-fixture";
import type { TestRepo } from "./git-repo";
import { joinedDocs, phaseDoc, questionDoc, sessionDoc } from "./record-factories";
import { sessionDocPath } from "../sessions/session-doc";
import type { WorkerHandle } from "../crew/worker-ownership";
import { claimDocument, runtimeSession } from "./runtime-claim-factories";
import { joinedFiles } from "./tree";

const specs = ["aardvark", "absent", "beta"];
const phases = [phaseDoc({ pr: "A" })];

export function boardFiles(repo: TestRepo) {
  for (const spec of specs) {
    joinedFiles(repo, phases, spec);
    repo.write("docs/specs/" + spec + "/reviews/trial.md", "# Trial review\n");
  }
}

function board(f: Fixture) {
  f.socket.state.request = "oversee-crew";
  const docs: Record<string, object> = {};
  for (const spec of specs) {
    const owner = spec === "aardvark" ? "another runner" : undefined;
    const status = spec === "absent" ? "paused" : "active";
    Object.assign(docs, joinedDocs(spec, phases, { owner, status, layout: RECORD_LAYOUT,
      ...(spec === "beta" && { ship: "auto" }) }));
    docs[prDocPath(spec, "A")] = notOpenedPrDoc(spec, "A");
  }
  f.publish(docs);
  f.run = join(f.crew.machine.native.common, "spec-board/crew/run.md");
  return f;
}

export function boardTrees(repo: TestRepo) {
  for (const spec of specs) repo.addWorktree(spec, "feat/" + spec + "-pr-a").commitAll("Keep " + spec);
}

export function boardChecks(setup: () => Fixture) {
  test("board crew command rejects competing registration and a missing private binding", async () => {
    const f = board(setup());
    expect((await f.invoke(false)).ok).toBeFalse();
    const ref = { ...f.self.ref, id: "other" };
    f.hooks.beforePush = () => f.publish({ [sessionDocPath(ref)]: sessionDoc({ ref, mode: "overseer", spec: "beta",
      who: "spec-tests", host: f.crew.machine.native.holder.host, tree: "work", branch: "main", planVersion: 1,
      lastWriteAt: new Date().toISOString().split(".")[0] + "Z" }) });
    expect((await f.invoke()).ok).toBeFalse();
    expect(f.repo.git("--git-dir", f.repo.origin, "show", RECORD_REF + ":" + sessionDocPath(ref))).toContain("other");
    expect(f.socket.calls).not.toContain("thread/start");
    expect(f.socket.frames).toBeEmpty();
  }, 30000);

  test("board crew command skips other owners, paused and parked specs and preserves slots on pause", async () => {
    const f = board(setup());
    const { state, frames, calls } = f.socket;
    const path = questionDocPath("beta", "q1");
    const parked = questionDoc({ about: "beta#1" });
    f.publish({ [path]: parked });
    expect(unwrap(await f.invoke())).toContain("alpha phase 1");
    expect(readFileSync(f.run, "utf8")).not.toContain("spec:");
    expect(f.worker()).toMatchObject({ state: "owned", handle: { reservation: { target: { spec: "alpha", id: "1" } } } });
    const run = readFileSync(f.run, "utf8");
    writeFileSync(f.run, run.replace("state: running", "state: paused"));
    expect((await f.invoke()).ok).toBeFalse();
    expect(calls.filter(m => m === "thread/start")).toHaveLength(1);
    expect(frames).toHaveLength(1);
  }, 300000);

  restartIndependent(setup);
  test("board crew command isolates simultaneous q1 decisions", async () => paired(board(setup())), 300000);
}

function restartIndependent(setup: () => Fixture) {
  test("board crew command restarts independent work exactly once after reply loss", async () => {
    const f = board(setup());
    const { state, frames, calls } = f.socket;
    f.publish({ [questionDocPath("alpha", "q1")]: questionDoc({ about: "alpha#1" }),
      [questionDocPath("alpha", "q2")]: questionDoc({ id: "q2", about: "alpha#2" }) });
    state.lose = true;
    expect((await f.invoke()).ok).toBeFalse();
    expect(f.worker()).toMatchObject({ state: "outcome-unknown", reservation: { target: { spec: "beta", id: "1" } } });
    const session = { ...f.self.ref, id: state.workerId };
    f.snapshot.sessions = [f.self, runtimeSession(session, { cwd: state.worker, status: "busy" })];
    expect(unwrap<string>(await restart(f))).toContain("beta phase 1");
    const saved = readFileSync(f.file, "utf8");
    expect(unwrap<string>(await restart(f))).toContain("assigned");
    expect(readFileSync(f.file, "utf8")).toBe(saved);
    expect(calls.filter(m => m === "thread/start")).toHaveLength(1);
    expect(frames).toHaveLength(1);
    const brief = JSON.parse(frames[0]!).params.input[0].text;
    expect(brief).toContain("Ship mode for this spec: auto.");
    expect(JSON.parse(brief.split("\n")[1])).toMatchObject({
      request: "execute beta 1", cwd: state.worker,
    });
  }, 300000);
}

function ask(f: Fixture, handle: WorkerHandle) {
  const { session, reservation: { target: { spec }, machine, user, cwd } } = handle;
  const actor = { ref: session, host: machine };
  const question = { ...questionDoc({ about: spec + "#1", askedBy: session.id, question: "Ready " + spec + "?" }), askedBySession: actor };
  f.publish({
    [sessionDocPath(session)]: sessionDoc({ ...actor, spec, mode: "execute", who: user,
      branch: "feat/" + spec + "-pr-a", tree: basename(cwd), planVersion: 1, lastWriteAt: new Date().toISOString().split(".")[0] + "Z" }),
    [questionDocPath(spec, "q1")]: question,
  });
  f.socket.state.report = "Waiting for a decision";
  f.snapshot.sessions = [...f.snapshot.sessions, runtimeSession(session, { cwd, status: "idle" })];
  return question;
}

async function start(f: Fixture, spec: string) {
  expect(unwrap(await f.invoke())).toContain(spec + " phase 1");
  const rows = reservationDocument(readFileSync(f.file, "utf8"), f.crew.machine.native.common);
  const row = rows?.find(w => w.state === "owned" && w.handle.reservation.target.spec === spec);
  if (row?.state !== "owned") throw Error("missing " + spec);
  return row.handle;
}

async function paired(f: Fixture) {
  const { state, frames, calls, previous } = f.socket;
  const alpha = await start(f, "alpha");
  const original = ask(f, alpha);
  const held = claimDocument({ ref: alpha.session, workspace: alpha.reservation.cwd, branch: "feat/alpha-pr-a",
    claimedAt: new Date().toISOString() });
  const claims = join(alpha.reservation.repository, "spec-board/claims");
  const bytes = JSON.stringify(held.record);
  f.repo.write(".git/spec-board/claims/alpha#1.json", bytes);
  const first = { ...state };
  previous.set(state.workerId, first);
  Object.assign(state, { workerId: "second", turn: "assigned2", name: null, input: undefined, report: "" });
  const beta = await start(f, "beta");
  ask(f, beta);
  const second = { ...state };
  previous.set(state.workerId, second);
  const saved = readFileSync(f.file, "utf8");
  Object.assign(state, { request: "status" });
  const status = unwrap(await f.invoke());
  expect(status).toContain("Ready alpha?");
  expect(status).toContain("Ready beta?");
  const { notices, time } = decisions(f, true);
  const ports = f.crew.decisions!;
  ports.writerCurrent = (run, tip) => run.spec === null && f.repo.git("--git-dir", f.repo.origin, "rev-parse", RECORD_REF) === tip;
  const doc = (spec: string) => JSON.parse(f.repo.git("--git-dir", f.repo.origin, "show", RECORD_REF + ":" + questionDocPath(spec, "q1")));
  Object.assign(state, first);
  ports.authority = binding => ({ kind: "routine", binding, answer: "Carry on", revision: "1" });
  expect(unwrap(await f.invoke(true, "crew", "check", "alpha", "1"))).toContain("decided");
  expect(doc("alpha").answer).toMatchObject({ text: "Carry on", by: "overseer", actor: { ref: f.self.ref } });
  Object.assign(state, second);
  ports.authority = binding => ({ kind: "human", binding });
  expect(unwrap(await f.invoke())).toContain("held");
  time.now += 86400000;
  expect(unwrap(await f.invoke())).toContain("held");
  expect(notices).toHaveLength(1);
  expect(notices).toMatchObject([{ spec: "beta", phase: "1", question: "Ready beta?" }]);
  expect(doc("beta")).not.toHaveProperty("answer");
  f.publish({ [questionDocPath("alpha", "q1")]: { ...original, question: "Changed?", answer: doc("alpha").answer } });
  expect((await f.invoke()).ok).toBeFalse();
  expect(readFileSync(f.file, "utf8")).toBe(saved);
  expect(calls.filter(m => m === "thread/start")).toHaveLength(2);
  expect(frames).toHaveLength(2);
  expect(readdirSync(claims)).toEqual(["alpha#1.json"]);
  expect(readFileSync(join(claims, "alpha#1.json"), "utf8")).toBe(bytes);
}
