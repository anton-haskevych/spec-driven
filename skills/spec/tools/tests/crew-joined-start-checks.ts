import { expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { sessionDoc } from "./record-factories";
import { sessionDocPath } from "../sessions/session-doc";
import { RECORD_REF } from "../record/layout";
import { runtimeSession } from "./runtime-claim-factories";
import { unwrap } from "./crew-tick-fixture";
import type { Fixture } from "./crew-joined-refill-git";

export function startChecks(setup: (alias?: boolean, files?: boolean) => Fixture) {
  test.each(["canonical", "alias"])("joined crew starts once and resumes its original worker via %s", async mode => {
    const alias = mode === "alias";
    const f = setup(alias);
    const { socket, repo, assets, self: { ref: own } } = f;
    const { state, frames } = socket;
    state.lose = alias;
    expect(existsSync(f.run)).toBeFalse();
    const result = await f.invoke();
    expect(frames).toHaveLength(1);
    expect(socket.calls.filter(m => m === "thread/start")).toHaveLength(1);
    expect(JSON.parse(repo.git("--git-dir", repo.origin, "show", RECORD_REF + ":" + sessionDocPath(own)))).toMatchObject({ mode: "overseer", ref: own });
    const before = [repo.git("ls-remote", "origin"), readFileSync(f.run, "utf8")];
    expect(result.ok, JSON.stringify(result)).toBe(!alias);
    expect(frames).toHaveLength(1);
    const input = JSON.parse(frames[0]!).params.input;
    expect(input[0].text).toContain("3–5 independent reviewers");
    expect(input[0].text).toContain("hold-for-review");
    expect(input[1].path).toBe(join(assets.root, "skills/spec/SKILL.md"));
    const target = JSON.parse(input[0].text.split("\n")[1]);
    expect(target).toMatchObject({ request: "execute alpha 1", cwd: state.worker, revision: assets.revision });
    expect(f.worker()?.state).toBe(alias ? "outcome-unknown" : "owned");
    const worker = { source: own.source, id: "worker" };
    f.snapshot.sessions = [f.self, runtimeSession(worker, { cwd: state.worker, status: "busy" }),
      runtimeSession({ ...worker, id: "recon" }, { cwd: state.worker, parent: worker })];
    if (alias) {
      state.changed = true;
      expect((await f.invoke()).ok).toBeFalse();
      expect(f.worker()?.state).toBe("outcome-unknown");
      state.changed = false;
    }
    expect(unwrap(await f.invoke())).toContain("assigned");
    expect(f.worker()).toMatchObject({ state: "owned", handle: { turn: "assigned", session: worker,
      reservation: { slot: 1, cwd: state.worker, launchKey: target.launchKey } } });
    state.controllerTurn = "substituted";
    expect((await f.invoke()).ok).toBeFalse();
    state.controllerTurn = "turn";
    state.changed = true;
    expect((await f.invoke()).ok).toBeFalse();
    state.changed = false;
    await checkStatus(f, alias);
    expect([repo.git("ls-remote", "origin"), readFileSync(f.run, "utf8")]).toEqual(before);
    expect(socket.calls.filter(m => m === "thread/start")).toHaveLength(1);
    expect(frames).toHaveLength(1);
  }, 120_000);
  refusalChecks(setup);
}

async function checkStatus(f: Fixture, alias: boolean) {
  const { socket, repo } = f;
  const { state, calls } = socket;
  const stored = readFileSync(f.file, "utf8");
  const refs = repo.git("show-ref");
  const start = calls.length;
  state.waiting = true;
  state.request = alias ? "alpha" : "status alpha";
  state.skill = socket.skills[alias ? 2 : 0]!;
  const status = unwrap(await f.invoke());
  expect(status).toContain("Slot 1 held");
  expect(status).toContain("attention");
  expect(readFileSync(f.file, "utf8")).toBe(stored);
  expect(repo.git("show-ref")).toBe(refs);
  expect(calls.slice(start).some(m => ["thread/start", "turn/start", "thread/resume", "turn/interrupt"].includes(m))).toBeFalse();
}

function refusalChecks(setup: (alias?: boolean, files?: boolean) => Fixture) {
  test.each(["files", "race"])("joined crew refuses %s before creating a run", async mode => {
    const f = setup(false, mode === "files");
    const { socket, repo, crew: { machine: { native: { own, holder } } } } = f;
    const other = { ...own, id: "competitor" };
    if (mode === "race") f.hooks.beforePush = () => f.publish({ [sessionDocPath(other)]: sessionDoc({
      ref: other, mode: "overseer", spec: "alpha", who: holder.user, host: holder.host, tree: "work", branch: "main",
      planVersion: 1, lastWriteAt: new Date().toISOString().split(".")[0] + "Z",
    }) });
    expect((await f.invoke()).ok).toBeFalse();
    if (mode === "race") expect(repo.git("--git-dir", repo.origin, "show", RECORD_REF + ":" + sessionDocPath(other))).toContain("competitor");
    expect(existsSync(f.run)).toBeFalse();
    expect(socket.calls).not.toContain("thread/start");
  }, 30_000);
  test("no public route or incomplete sources can open the controller", async () => {
    const f = setup();
    const { socket } = f;
    expect((await f.invoke(false)).ok).toBeFalse();
    f.crew.machine.observation.current = async () => false;
    expect((await f.invoke()).ok).toBeFalse();
    expect(socket.calls).toBeEmpty();
    expect(existsSync(f.run)).toBeFalse();
  }, 15_000);
  test("contradicted delegation cannot start a worker", async () => {
    const f = setup();
    const { socket } = f;
    f.delegation.state = "contradicted";
    expect((await f.invoke()).ok).toBeFalse();
    expect(socket.calls).not.toContain("thread/start");
    expect(socket.frames).toBeEmpty();
    expect(existsSync(f.file)).toBeFalse();
  }, 90_000);
}
