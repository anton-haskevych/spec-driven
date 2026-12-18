import { expect, test } from "bun:test";
import { crewWait } from "../commands/crew/wait";
import type { WorkerHandle } from "../crew/worker-ownership";
import { withCrewHost } from "../runtime/crew-host";
import { nativeCrew } from "../runtime/codex/native-crew";
import { LOCAL_CODEX } from "../runtime/sessions";
import { nativeThread } from "./codex-fixture";
import { fakeClock } from "./fake-clock";
import { strictRunner } from "./stub-runner";

test("a quiet Codex wait reuses entry then reads just the watched thread and turn", async () => {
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
  await host.refresh();
  const entry = calls.length;
  const output = await withCrewHost(host, () => crewWait("/repo", ["codex-one"], { runner: strictRunner([]), clock }));
  expect(output).toContain("blocked");
  expect(clock.now()).toBe(40_000);
  expect(calls.slice(entry)).toEqual(["thread/read one", "thread/turns/list one", "thread/read one", "thread/turns/list one"]);
});
