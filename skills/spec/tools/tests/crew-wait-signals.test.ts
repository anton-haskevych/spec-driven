import { workerSignals } from "../runtime/codex/worker-signals";
import { systemClock } from "../pr/babysit/poll";
import { expect, test } from "bun:test";
import { waitLoop, type Watch } from "../crew/wait-loop";
import { fakeClock } from "./fake-clock";
import type { WatchedWorker } from "../crew/watched-workers";

const seen = (id: string, state: "working" | "done" | "unknown"): WatchedWorker[] => [{ id, title: "alpha execute 1",
  liveness: state === "working" ? { kind: "running" } : state === "done" ? { kind: "ended", proof: "turn-finished" } : { kind: "unknown", reason: "no list" } }];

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
  const result = await waitLoop(request, clock, { read: async () => {
    samples.push(clock.now());
    if (samples.length === 1) {
      await clock.sleep(7);
      notify(); notify(); notify();
    }
    return seen("w", "working");
  } }, watch);
  expect(samples).toEqual([0, 7, 20, 40]);
  expect(remote).toEqual([7, 50]);
  expect([result, closed]).toEqual(["released", 1]);
});

test("unknown evidence cannot hide a verified review or claim release", async () => {
  const sources = new Map<string, boolean>();
  const result = await waitLoop(request, fakeClock(), { read: async () => { throw Error("no list"); } }, {
    handled: new Map(), local: () => undefined, remote: () => { throw Error("offline"); }, reviews: () => "review",
    observed: (kind, ok) => sources.set(kind, ok),
  });
  expect(result).toBe("review");
  expect(Object.fromEntries(sources)).toEqual({ worker: false, remote: false, reviews: true });
});

test("a dropped hint is recovered at the original fallback", async () => {
  const clock = fakeClock();
  let checks = 0;
  expect(await waitLoop(request, clock, { read: async () => seen("w", ++checks === 2 ? "done" : "working") })).toContain("not running");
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
  const reason = await waitLoop({ ...request, ids: ["codex-w"], intervalMs: 10000, timeoutMs: 3000 }, systemClock, { read: async () => {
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
    return seen("codex-w", connections === 2 ? "done" : "working");
  } }, { handled: new Map(), local: () => undefined, remote: () => undefined,
    subscribe(wake) { notify = wake; return signals.close; } });
  frame(status("w"));
  expect([connections, hints]).toEqual([2, 3]);
  expect(reason).toContain("not running");
});
