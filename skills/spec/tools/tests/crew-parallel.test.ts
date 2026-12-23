import { withControl } from "../crew/controller";
import { beginRetirement, finishRetirement } from "../crew/retirement";
import type { CrewDeps, RunFileStore } from "../crew/deps";
import { changeIfUnchanged } from "../claims/atomic-file";
import { crewLaunch } from "../commands/crew/launch";
import { recordShutdown,  } from "../crew/background-admission";
import { releaseWorker } from "../crew/release-worker";
import { runFileStore } from "../crew/deps";
import { withCaller, type CallerContext } from "../runtime/caller-context";
import { LOCAL_CODEX } from "../runtime/sessions";
import { boardInputs, specFixture } from "./board-factories";
import { phaseState } from "./factories";
import { expect, test } from "bun:test";
import { readFileSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { crewTick, scheduleCrew } from "../commands/crew/tick";
import { parseRunFile } from "../crew/run-state";
import { readReservations } from "../crew/machine-participants";
import { dispatchLegacy } from "../runtime/legacy-writer";
import type { WorkerHost } from "../runtime/worker-host";
import { fastCrewDeps, stoppedCodex } from "./crew-fake-deps";
import { crewTree, env, tickPorts } from "./crew-tick-fast";
import { offer, unwrap, world } from "./crew-tick-fixture";

test("refill prepares distinct lanes up to capacity and reports them in priority order", async () => {
  const tree = crewTree();
  const resume = Promise.withResolvers<void>();
  const second = Promise.withResolvers<void>();
  const preparing: string[] = [];
  const { fake } = tickPorts(world(offer("one"), offer("one", "2"), offer("two"), offer("three")), []);
  const start = fake.launch;
  fake.launch = async request => {
    preparing.push(request.spec);
    if (request.spec === "one") await resume.promise;
    else second.resolve();
    return start(request);
  };
  tree.run({ workers: 2 });
  const tick = crewTick(tree.root, [], fastCrewDeps(tree.root, { env }), fake);
  try {
    await second.promise;
    expect(preparing).toEqual(["one", "two"]);
  } finally { resume.resolve(); await tick; tree.cleanup(); }
  expect(await tick).toMatch(/one execute 1[\s\S]*two execute 1/);
});

test("an uncertain send keeps its place instead of spending it again on a fallback", async () => {
  const tree = crewTree();
  try {
    tree.run({ workers: 1 });
    const { fake } = tickPorts(world(offer("one"), offer("two")), []);
    const calls: string[] = [];
    fake.launch = async request => {
      calls.push(request.spec);
      return { uncertain: true, text: "No receipt" };
    };
    const deps = fastCrewDeps(tree.root, { env, machine: { automatic: true, host: "mac", directory: () => tree.root } });
    const outcome = await scheduleCrew(tree.root, [], deps, fake);
    expect(outcome).toMatchObject({ kind: "scheduled", started: [], uncertain: ["one#1"], complete: false });
    expect(calls).toEqual(["one"]);
  } finally { tree.cleanup(); }
});

test.each(["one", "two"])("a delayed %s placement never discards the other receipt", async slow => {
  const tree = crewTree();
  const file = tree.run({ workers: 2 });
  const root = realpathSync(tree.root);
  const names = ["one", "two"];
  const fast = names.find(n => n !== slow)!;
  const resume = Promise.withResolvers<void>();
  const deps = fastCrewDeps(root, { env, claude: names.map(name =>
    [["claude", "--bg", "-n", name + " execute 1"], { stdout: "backgrounded · job-" + name + " · " + name + " execute 1" }]),
    place: async spec => {
      if (spec === slow) await resume.promise;
      return { ok: true, value: { kind: "found", path: "/trees/" + spec, branch: "feat/" + spec } };
    },
  });
  const { fake } = tickPorts(world(...names.map(name => offer(name))), []);
  const read = () => parseRunFile(readFileSync(file, "utf8")).launched.map(r => r.id);
  const durable = Promise.withResolvers<void>();
  const poll = setInterval(() => { if (read().length) durable.resolve(); }, 10);
  const pending = dispatchLegacy(root, ["crew", "tick"], deps.runner, () =>
    crewTick(root, [], deps, { world: fake.world }), { refusal: "none" });
  try {
    try {
      await Promise.race([durable.promise, pending]);
      expect(read()).toEqual(["job-" + fast]);
      const rival = await crewTick(root, [], deps, { ...fake, world: async () => {
        throw Error("competing tick entered selection during placement");
      } });
      expect(rival).toContain("already scheduling");
    } finally { clearInterval(poll); resume.resolve(); await pending; }
    expect(await pending).toContain("2 launched");
    expect(read().sort()).toEqual(["job-one", "job-two"]);
    expect(readReservations(join(root, ".git"))).toMatchObject([{ backgroundId: "job-one" }, { backgroundId: "job-two" }]);
    expect(deps.runner.calls.filter(a => a[1] === "--bg")).toHaveLength(2);
  } finally { tree.cleanup(); }
});

test("a stopped native assignment saves shutdown and retires while a sibling reply is outstanding", async () => {
  const tree = crewTree();
  const root = realpathSync(tree.root);
  const common = join(root, ".git");
  const paused = Promise.withResolvers<void>();
  const resume = Promise.withResolvers<void>();
  const calls: string[] = [];
  const own = { id: "owner", source: LOCAL_CODEX };
  const host: CallerContext = {
    own, sessions: [], revision: "sha256:" + "a".repeat(64),
    crew: true, refresh: async () => {},
  };
  const codex: WorkerHost = { ...stoppedCodex, async start({ title, cwd }, gate) {
    const thread = title.split(" ")[0]!;
    expect(await gate({ title, cwd, thread: { id: thread, digest: "d".repeat(64) } }, () => calls.push(thread))).toBeUndefined();
    if (thread === "second") { paused.resolve(); await resume.promise; }
    return { kind: "started", worker: { id: "codex-" + thread, sessionId: thread, firstTurn: "turn" } };
  } };
  tree.run({ workers: 2, overseer: "codex-owner" });
  const board = boardInputs(["first", "second"].map(spec => specFixture(spec, { phases: [phaseState()] })),
    { sessions: { ok: true, value: [] } });
  const deps = fastCrewDeps(root, { env: { CODEX_THREAD_ID: own.id }, observeBoard: async () => ({ ok: true, value: board }),
    machine: { automatic: true, host: "mac", directory: () => join(root, "machine") },
    place: async spec => ({ ok: true, value: { kind: "found", branch: "feat/" + spec, path: join(root, spec) } }),
    gitAnswers: [[["git", "rev-parse", "--verify", "--quiet", "refs/remotes/origin/feat/first"], { code: 1 }]],
  });
  deps.hosts.codex = codex;
  const store = unwrap(runFileStore(root, deps.runner));
  const launch = (spec: string) => crewLaunch(root, ["execute", spec, "1"], deps);
  try {
    await withCaller(host, async () => {
      expect(await launch("first")).toContain("Launched:");
      const pending = launch("second");
      try {
        await Promise.race([paused.promise, pending.then(text => { throw Error(text); })]);
        const first = readReservations(common)?.[0];
        if (first?.state !== "owned") throw Error("missing first worker");
        expect(await recordShutdown(store, deps, first.handle, "b".repeat(64))).toMatchObject({ ok: true });
        await retireDuringReply(store, deps, root, resume.resolve);
      } finally { resume.resolve(); await pending; }
      expect(await pending).toContain("Launched:");
      expect(parseRunFile(store.read()!).launched).toMatchObject([{ id: "codex-second" }]);
      expect(readReservations(common)).toMatchObject([{ state: "owned", handle: { session: { id: "second" } } }]);
      expect(calls).toEqual(["first", "second"]);
    });
  } finally { tree.cleanup(); }
});

async function retireDuringReply(store: RunFileStore, deps: CrewDeps, root: string, reply: () => void) {
  const common = join(root, ".git");
  const text = store.read()!;
  const entry = parseRunFile(text).launched[0]!;
  const worker = readReservations(common)?.[0];
  if (worker?.state !== "owned" || !worker.handle.reservation.checkout?.shutdown) throw Error("missing shutdown");
  const codex = [{ known: { id: entry.id, title: entry.title }, handle: worker.handle, reading: { id: entry.id, facts: { runtime: "codex", turn: "finished", shutdown: "verified" } as const } }];
  const outcome = { entry, log: "closed first", repeat: false };
  const intent = beginRetirement(text, worker, outcome);
  const durable = Promise.withResolvers<void>();
  const poll = setInterval(() => { if (readReservations(common)?.[1]?.state === "owned") durable.resolve(); }, 10);
  const { codex: host } = deps.hosts;
  deps.hosts.codex = { ...host, async list(known) {
    reply();
    await durable.promise;
    return host.list(known);
  } };
  try {
    const retired = await dispatchLegacy(root, ["crew", "tick"], deps.runner, () =>
      withControl(store, text, "busy", async () => {
        expect(changeIfUnchanged(store.path, text, intent)).toBeTrue();
        expect(await releaseWorker(store, deps, intent, { worker, codex, control: current => current === intent })).toMatchObject({ ok: true });
        return changeIfUnchanged(store.path, intent, finishRetirement(intent, outcome)) ? "retired" : "changed";
      }), { refusal: "none" });
    expect(retired).toBe("retired");
  } finally { clearInterval(poll); }
}
