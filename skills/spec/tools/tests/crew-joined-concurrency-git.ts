import { expect, test } from "bun:test";
import { readFileSync, renameSync, writeFileSync } from "node:fs";
import { reservationDocument } from "../crew/reservations-document";
import { basename } from "node:path";
import type { WorkerHandle } from "../crew/worker-ownership";
import { sessionDocPath } from "../sessions/session-doc";
import { sessionDoc } from "./record-factories";
import { runtimeSession } from "./runtime-claim-factories";
import { decisions, launch, restart, type Fixture } from "./crew-joined-refill-git";
import { unwrap } from "./crew-tick-fixture";

export function concurrencyChecks(setup: () => Fixture) {
  test("joined concurrent slots survive lost reply and independent process restart", async () => {
    const f = setup();
    const { state, previous, frames, calls } = f.socket;
    const rows = () => reservationDocument(readFileSync(f.file, "utf8"), f.crew.machine.native.common);
    const first = await launch(f);
    const original = { ...state };
    previous.set(state.workerId, original);
    Object.assign(state, { name: null, workerId: "second", turn: "assigned2", input: undefined, lose: true });
    expect((await f.invoke()).ok).toBeFalse();
    expect(frames).toHaveLength(2);
    expect(rows()).toMatchObject([{ state: "owned", handle: first }, { state: "outcome-unknown" }]);
    const second = { source: first.session.source, id: state.workerId };
    f.snapshot.sessions = [...f.snapshot.sessions, runtimeSession(second, { cwd: state.worker, status: "busy" })];
    expect(unwrap<string>(await restart(f))).toContain("assigned2");
    const saved = rows();
    const b = saved?.[1];
    if (b?.state !== "owned") throw Error("missing second worker");
    expect(b.handle).toMatchObject({ session: second, turn: "assigned2", reservation: {
      slot: 2, generation: first.reservation.generation, cwd: state.worker, target: { id: "2" },
    } });
    expect(b.handle.reservation.cwd).not.toBe(first.reservation.cwd);
    expect(b.handle.reservation.launchKey).not.toBe(first.reservation.launchKey);
    previous.set(state.workerId, { ...state });
    Object.assign(state, original);
    expect(unwrap(await f.invoke(true, "crew", "check", "alpha", "1"))).toContain("slot 1 held");
    expect(rows()).toEqual(saved);
    await followBoth(f, first, b.handle);
    await refuseDrift(f, first, b.handle);
    expect(rows()).toEqual(saved);
    expect(calls.filter(m => m === "thread/start")).toHaveLength(2);
    expect(frames).toHaveLength(2);
  }, 300000);
}

async function followBoth(f: Fixture, first: WorkerHandle, second: WorkerHandle) {
  const { state, previous } = f.socket;
  const original = { ...state };
  Object.assign(state, { request: "status alpha" });
  const status = unwrap(await f.invoke());
  expect(status).toContain("Slot 1 held · alpha phase 1");
  expect(status).toContain("Slot 2 held · alpha phase 2");
  const docs = [first, second].map(({ session, reservation }) => {
    const { machine, user, cwd } = reservation;
    return [sessionDocPath(session), sessionDoc({ ref: session, host: machine, spec: "alpha", mode: "execute", who: user,
      branch: "feat/alpha-pr-" + basename(cwd).slice(-1), tree: basename(cwd), planVersion: 1,
      lastWriteAt: new Date().toISOString().split(".")[0] + "Z" })];
  });
  f.publish(Object.fromEntries(docs));
  const { notices } = decisions(f, true);
  Object.assign(state, previous.get("second"));
  expect(unwrap(await f.invoke())).toContain("slot 2 held");
  Object.assign(state, original);
  expect(unwrap(await f.invoke(true, "crew", "check", "alpha", "1"))).toContain("slot 1 held");
  expect(notices).toBeEmpty();
}

async function refuseDrift(f: Fixture, first: WorkerHandle, second: WorkerHandle) {
  const peer = f.snapshot.sessions.at(-1)!;
  peer.cwd = first.reservation.cwd;
  expect((await f.invoke()).ok).toBeFalse();
  peer.cwd = second.reservation.cwd;
  const text = readFileSync(f.file, "utf8");
  writeFileSync(f.file + ".replacement", text);
  renameSync(f.file + ".replacement", f.file);
  expect((await f.invoke()).ok).toBeFalse();
  Object.assign(f.socket.state, { controllerTurn: "fresh" });
  writeFileSync(f.file, JSON.stringify({ schemaVersion: 1, workers: [{ state: "owned", handle: second }] }));
  f.snapshot.sessions = [f.self, peer];
  expect((await f.invoke()).ok).toBeFalse();
  writeFileSync(f.file, text);
}
