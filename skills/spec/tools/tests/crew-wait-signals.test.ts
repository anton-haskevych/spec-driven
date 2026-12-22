import { realpathSync, renameSync } from "node:fs";
import { join } from "node:path";
import { workerSignals } from "../runtime/codex/worker-signals";
import { jobSignals } from "../runtime/claude/job-signals";
import { jobInventory } from "../runtime/claude/job-inventory";
import { systemClock } from "../pr/babysit/poll";
import { createTree } from "./tree";
import { strictRunner, stubRunner } from "./stub-runner";
import { expect, test } from "bun:test";
import { workerChange } from "../crew/roster";
import { waitLoop, type Watch } from "../crew/wait-loop";
import { fakeClock } from "./fake-clock";
import { agent } from "./crew-tick-fast";

const request = { ids: ["w"], intervalMs: 20, remoteMs: 50, timeoutMs: 100 };

test("a burst during a read causes one more sample without shifting either deadline", async () => {
  const clock = fakeClock();
  const samples: number[] = [];
  const remote: number[] = [];
  let closed = 0;
  let notify = () => {};
  const watch: Watch = {
    handled: new Map(), local: () => undefined,
    remote() { remote.push(clock.now()); return remote.length === 2 ? "released" : undefined; },
    subscribe(wake) { notify = wake; return () => { closed++; }; },
  };
  const result = await waitLoop(request, clock, async () => {
    samples.push(clock.now());
    if (samples.length === 1) {
      await clock.sleep(7);
      notify(); notify(); notify();
    }
    return { ok: true, value: [agent("w", "working")] };
  }, watch);
  expect(samples).toEqual([0, 7, 20, 40]);
  expect(remote).toEqual([7, 50]);
  expect([result, closed]).toEqual(["released", 1]);
});

test("unknown evidence cannot hide a verified review or claim release", async () => {
  const sources = new Map<string, boolean>();
  const result = await waitLoop(request, fakeClock(), async () => ({ ok: true, value: [agent("w", "unknown")] }), {
    handled: new Map(), local: () => undefined, remote: () => { throw Error("offline"); }, reviews: () => "review",
    observed: (kind, ok) => sources.set(kind, ok),
  });
  expect(result).toBe("review");
  expect(Object.fromEntries(sources)).toEqual({ worker: false, local: true, remote: false, reviews: true });
});

test("a dropped hint is recovered at the original fallback", async () => {
  const clock = fakeClock();
  let checks = 0;
  expect(await waitLoop(request, clock, async () => ({ ok: true,
    value: [agent("w", ++checks === 2 ? "done" : "working")] }))).toBe("w done");
  expect([checks, clock.now()]).toEqual([2, 20]);
});

test("Codex filters unrelated frames, coalesces duplicates, and resamples after disconnect", async () => {
  let frame = (_value: Record<string, unknown>) => {};
  let lost = () => {};
  let connections = 0;
  let reads = 0;
  let hints = 0;
  let sibling = 0;
  const signals = workerSignals(["codex-w"], () => { hints++; notify(); }, async (receive, disconnect) => {
    connections++;
    frame = value => receive?.(value);
    lost = disconnect;
    return { ok: true, value: { close: disconnect, async request() { throw Error("unexpected RPC"); } } };
  });
  const remove = signals.subscribe(["codex-sibling"], () => { sibling++; });
  let notify = () => {};
  const status = (threadId: string) => ({ method: "thread/status/changed", params: { threadId, status: { type: "idle" } } });
  const reason = await waitLoop({ ...request, ids: ["codex-w"], intervalMs: 10000, timeoutMs: 3000 }, systemClock, async () => {
    await signals.ready;
    reads++;
    if (reads === 1) {
      frame(status("sibling"));
      expect(sibling).toBe(1);
      remove();
      frame(status("sibling"));
      expect(sibling).toBe(1);
      frame(status("other"));
      frame({ method: "turn/completed", params: { threadId: "w" } });
      expect(hints).toBe(0);
      frame(status("w")); frame(status("w"));
    } else if (reads === 2) {
      lost();
      frame(status("w"));
    }
    return { ok: true, value: [agent("codex-w", connections === 2 ? "done" : "working")] };
  }, { handled: new Map(), local: () => undefined, remote: () => undefined,
    subscribe(wake) { notify = wake; return signals.close; } });
  frame(status("w"));
  expect([reason, connections, hints, reads]).toEqual(["codex-w done", 2, 3, 3]);
});

test("a finished Claude job counts as done while its idle process stays open", () => {
  const tree = createTree("job-idle-");
  try {
    const home = realpathSync(tree.root);
    const id = "a1234567", pid = 3131, procStart = "Sat Dec 19 22:00:00 2026";
    const job = { sessionId: id + "-1234-4567-8912-123456789abc", name: "alpha execute 1", cwd: home };
    const runner = stubRunner([[["ps", "-o"], { stdout: pid + " " + procStart }]]);
    const change = (state: string, status: string) => {
      tree.write("jobs/" + id + "/state.json", JSON.stringify({ ...job, state }));
      tree.write("sessions/" + pid + ".json", JSON.stringify({ ...job, pid, procStart, kind: "bg", status, updatedAt: 1 }));
      const jobs = jobInventory(home, home, runner);
      if (!jobs.ok) throw Error(jobs.reason);
      return workerChange(new Map(), jobs.value, [id]);
    };
    expect(change("done", "busy")).toEqual([]);
    expect(change("done", "shell")).toEqual([]);
    expect(change("working", "idle")).toEqual([]);
    expect(change("done", "idle")).toEqual([id + " done"]);
    expect(change("blocked", "idle")).toEqual([id + " blocked"]);
  } finally { tree.cleanup(); }
});

test("a replaced Claude job wakes one verified wait, a sibling job stays quiet", async () => {
  const tree = createTree("job-signal-");
  try {
    const home = realpathSync(tree.root);
    const id = "a1234567";
    const update = (job: string, state: string) => {
      const file = tree.write("jobs/" + job + "/next", JSON.stringify({
        sessionId: job + "-1234-4567-8912-123456789abc", name: "alpha execute 1", cwd: "/lane", state,
      }));
      renameSync(file, join(home, "jobs", job, "state.json"));
    };
    update(id, "working");
    update("bbbbbbbb", "working");
    const runner = strictRunner([]);
    let reads = 0;
    let signals = 0;
    const started = performance.now();
    let waiting = true;
    // A busy Mac can drop a file event, so keep replacing the job until the wait ends.
    const replacements = async () => {
      await Bun.sleep(50);
      update("bbbbbbbb", "done");
      while (waiting) {
        await Bun.sleep(100);
        update(id, "done");
      }
    };
    const writes = replacements();
    const reason = await waitLoop({ ...request, ids: [id], intervalMs: 60000, remoteMs: 60000, timeoutMs: 15000 },
      systemClock, async () => {
        reads++;
        return jobInventory(home, home, runner);
      }, { handled: new Map(), local: () => undefined, remote: () => undefined,
        subscribe: wake => jobSignals(home, [id], () => { signals++; wake(); }) })
      .finally(() => { waiting = false; });
    await writes;
    expect(reason).toBe(id + " done");
    expect(signals).toBeGreaterThan(0);
    expect(reads).toBeGreaterThanOrEqual(2);
    expect(performance.now() - started).toBeLessThan(15000);
  } finally { tree.cleanup(); }
}, 20_000);
