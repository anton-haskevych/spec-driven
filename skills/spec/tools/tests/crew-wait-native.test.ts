import { assignedWorker } from "./crew-native-fixture";
import { expect, test } from "bun:test";
import { crewWait } from "../commands/crew/wait";
import type { WorkerHandle } from "../crew/worker-ownership";
import { withSessionHost } from "../runtime/crew-host";
import { nativeCrew } from "../runtime/codex/native-crew";
import { LOCAL_CODEX } from "../runtime/sessions";
import { nativeThread } from "./codex-fixture";
import { fakeClock } from "./fake-clock";
import { strictRunner } from "./stub-runner";

test("a quiet Codex wait observes just the watched turn from its first sample", async () => {
  const own = { source: LOCAL_CODEX, id: "controller" };
  const workers: WorkerHandle[] = ["one", "two"].map(id => ({
    session: { source: LOCAL_CODEX, id }, turn: "original",
    reservation: { repository: "/repo/.git", source: LOCAL_CODEX, run: "run-alpha.md", generation: "g",
      slot: 1, launchKey: id, revision: "sha256:" + "a".repeat(64), machine: "mac", user: "me",
      target: { kind: "execute", spec: "alpha", id: "1" }, cwd: "/" + id },
  }));
  const calls: string[] = [];
  const clock = fakeClock();
  const host = nativeCrew({ own, cwd: "/controller", root: "/plugin", revision: "r", workers: () => workers,
    rpc: { close() {}, async request(method, { threadId }) {
      const id = String(threadId);
      calls.push(method + " " + id);
      const activeFlags = clock.now() >= 40_000 ? ["approval"] : [];
      const thread = { ...nativeThread(id, "/" + id).thread, name: "alpha execute 1", status: { type: "active", activeFlags } };
      const data = method === "thread/loaded/list" ? ["controller"] : [{ id: "original", status: "inProgress" }];
      return { ok: true, value: method === "thread/read" ? { thread } : { nextCursor: null, data } };
    } },
  });
  await host.refresh("wait");
  const output = await withSessionHost(host, () => crewWait("/repo", ["codex-one"], { runner: strictRunner([]), clock }));
  expect(output).toContain("blocked");
  expect(clock.now()).toBe(40_000);
  expect(calls.filter(call => call.endsWith(" two"))).toEqual([]);
  expect(calls.filter(call => call === "thread/turns/list one")).toHaveLength(3);
});

test("the first terminal sample requires shutdown and a current assignment", async () => {
  const f = await assignedWorker();
  const read = () => withSessionHost(f.host, () => crewWait("/repo", ["codex-worker"], { clock: fakeClock(), runner: strictRunner([]) }));
  f.history.terminal = true;
  expect(await read()).toContain("Observation unavailable");
  f.history.terminal = false;
  expect(await read()).toBe("codex-worker done");
  f.handles.length = 0;
  expect(await read()).toContain("Observation unavailable");
});
