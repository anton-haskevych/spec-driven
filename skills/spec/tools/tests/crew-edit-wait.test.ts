import type { Worker } from "../crew/rules/crews";
import { closedWork } from "../crew/closed-work";
import { launchCrewSession } from "../commands/crew/launch-session";
import * as selection from "../commands/crew/tick-selection";
import { expect, test, spyOn } from "bun:test";
import { readFileSync, realpathSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { crewPreview } from "../commands/crew/readiness";
import { crewTick } from "../commands/crew/tick";
import { selectionWorld } from "../commands/crew/tick-ports";
import { selectWork } from "../commands/crew/tick-selection";
import { crewWait } from "../commands/crew/wait";
import { readReservations } from "../crew/machine-participants";
import { controllerToken, parseRunFile } from "../crew/run-state";
import { boardInputs, NOW, specFixture } from "./board-factories";
import { fastCrewDeps } from "./crew-fake-deps";
import { crewTree, env, tickPorts } from "./crew-tick-fast";
import { heldClaim, phaseEdges, phaseState } from "./factories";
import { fakeClock } from "./fake-clock";
import { sharedOrigin, waitDeps } from "./wait-deps";
import { stubRunner } from "./stub-runner";

const spec = "alpha";
const phase = (id: string, pr: string, needs: string[] = [], done = false, code = true) =>
  phaseState({ id, code, done, edges: phaseEdges({ declared: true, pr, needs }) });

function fixture(tree: ReturnType<typeof crewTree>, phases = [phase("2", "B")]) {
  const root = realpathSync(tree.root);
  const common = join(root, ".git");
  const path = tree.run({ spec });
  const read = () => readFileSync(path, "utf8");
  const controller = controllerToken(read());
  const item = specFixture(spec, { phases });
  item.node.specBranch = { cutFrom: "main", shipAlone: [] };
  const inputs = boardInputs([item], { sessions: { ok: true, value: [] } });
  const world = selectionWorld(inputs, NOW);
  const marker = (phase = "1") => {
    const nonce = crypto.randomUUID();
    return tree.write(".git/spec-board/workspace.legacy-" + process.pid + "-" + nonce,
      nonce + "|edit:" + JSON.stringify([common, root, spec, phase, []]));
  };
  const deps = fastCrewDeps(root, { env, machine: { automatic: true, host: "mac", directory: () => join(root, "machine") },
    gitAnswers: [
      [["git", "ls-remote", "--refs", "origin", "refs/spec-board/record", "refs/spec-claims/*"], { stdout: "" }],
      [["git", "remote", "get-url", "origin"], { code: 2, stderr: "No such remote" }],
    ],
    claude: [[["claude", "--bg"], { stdout: readFileSync(join(import.meta.dir, "fixtures", "claude-bg-stdout.txt"), "utf8") }]],
    observeBoard: async () => ({ ok: true, value: inputs }),
    place: async () => ({ ok: true, value: { kind: "found", path: join(root, "lane-b"), branch: "feat/alpha-pr-b" } }),
  });
  const { launch, ...ports } = tickPorts(world, []).fake;
  const tick = (beforeReservation?: () => void) => crewTick(root, ["--spec", spec, "--controller", controller], deps, {
    ...ports, ...(beforeReservation && { launch: (request: Parameters<typeof launch>[0]) => {
      beforeReservation();
      return launchCrewSession(request, { path, projectDir: root, read, write: text => writeFileSync(path, text) }, deps, deps.place!);
    } }),
  });
  const wait = (token = controller, clock = fakeClock()) => {
    const runner = stubRunner([[["git", "rev-parse"], { stdout: common }], [["git", "symbolic-ref"], { code: 1 }],
      [["git", "for-each-ref"], {}], [["git", "ls-remote"], {}]]);
    return crewWait(root, ["--controller", token, "--timeout", "1m"], waitDeps(root, { runner, clock }));
  };
  return { marker, deps, tick, read, wait, root, inputs, world, sends: () => deps.runner.calls.filter(a => a[1] === "--bg"),
    preview: () => crewPreview(root, spec, deps, inputs), rows: () => readReservations(common) };
}

test.each(["selection", "reservation", "placement"])("an edit during %s holds no unused slot and one worker starts after wake", async stage => {
  const tree = crewTree();
  try {
    const f = fixture(tree);
    let marker = "";
    if (stage === "selection") {
      marker = f.marker();
      const before = f.read();
      expect(await f.preview()).toContain("waiting for a board edit");
      expect(f.read()).toBe(before);
    } else if (stage === "placement") {
      const place = f.deps.place!;
      f.deps.place = (...args) => {
        expect(f.rows()).toMatchObject([{ state: "starting" }]);
        if (!marker) marker = f.marker();
        return place(...args);
      };
    }
    const result = await f.tick(stage === "reservation" ? () => { marker = f.marker(); } : undefined);
    expect(result).toContain("Waiting for a board edit");
    expect(result).toContain("0 launched · 0 for you");
    expect(f.sends()).toHaveLength(0);
    expect(f.rows()).toEqual([]);
    const held = f.read();
    expect(await f.wait("someone-else")).toContain("Observation unavailable");
    const unrelated = f.marker("other");
    expect(await f.wait()).toBe("heartbeat");
    unlinkSync(unrelated);
    const clock = fakeClock();
    if (stage === "selection") {
      const sleep = clock.sleep;
      clock.sleep = async ms => { await sleep(ms); unlinkSync(marker); };
    } else unlinkSync(marker);
    expect(await f.wait(undefined, clock)).toBe("Board edit changed");
    expect(clock.now()).toBe(stage === "selection" ? 2_000 : 0);
    expect(await f.wait()).toBe("Board edit changed");
    expect(f.read()).toBe(held);
    expect(await f.preview()).toContain("Crew picks 2");
    expect(await f.tick()).toContain("1 launched");
    expect(parseRunFile(f.read()).launched).toMatchObject([{ title: "alpha execute 2" }]);
    expect(await f.wait()).toContain("Observation unavailable");
    await f.tick();
    expect(f.sends()).toHaveLength(1);
  } finally { tree.cleanup(); }
});

test("unknown and replaced markers remain actionable even alongside an ordinary edit", async () => {
  const tree = crewTree();
  try {
    const f = fixture(tree);
    const marker = f.marker();
    await f.tick();
    const transfer = tree.write(".git/spec-board/workspace.legacy-transfer", "unknown");
    expect(await f.preview()).toContain("workspace.legacy-transfer");
    unlinkSync(transfer);
    writeFileSync(marker, "replaced");
    expect(await f.wait()).toBe("Board edit changed");
    expect(await f.tick()).toContain("not a lock this plugin wrote");
    expect(readFileSync(marker, "utf8")).toBe("replaced");
    expect(f.sends()).toHaveLength(0);
  } finally { tree.cleanup(); }
});

test("failed observation never promises an empty crew a wait it cannot start", async () => {
  const tree = crewTree();
  try {
    const f = fixture(tree);
    f.marker();
    f.world.claimSample = { local: [] };
    const result = await f.tick();
    expect(result).toContain("Observation unavailable");
    expect(result).not.toContain("Waiting for a board edit");
    expect(await f.wait()).toContain("Observation unavailable");
    expect(f.sends()).toHaveLength(0);
  } finally { tree.cleanup(); }
});

test("a full response cannot cancel the next independent pick when a sibling returns its unsent slot", async () => {
  const tree = crewTree();
  try {
    const f = fixture(tree, [phase("1", "A"), phase("2", "B"), phase("3", "C")]);
    tree.run({ spec, workers: 2 });
    const full = Promise.withResolvers<void>();
    const { fake, calls } = tickPorts(f.world, []);
    const launch = fake.launch;
    fake.launch = async request => {
      if (request.target === "1") { await full.promise; return { text: "placement cancelled" }; }
      if (request.target === "2") { full.resolve(); return { text: "capacity reached", full: true }; }
      return launch(request);
    };
    await crewTick(f.root, ["--spec", spec], f.deps, fake);
    expect(calls.launched).toEqual(["alpha 3"]);
  } finally { tree.cleanup(); }
});

test.each(["2", "alpha#2", "alpha#1-2"])("an open predecessor %s and human work never consult workspace admission", async need => {
  const tree = crewTree();
  try {
    const f = fixture(tree, [phase("1", "A", [], true), phase("2", "A", [], true),
      phase("3", "B", [need]), phase("4", "C", [], false, false)]);
    const marker = f.marker();
    const left: Worker = { id: "w", project: "crm", run: "r", host: "claude", kind: "execute", spec, target: "3", title: "alpha execute 3", madeAt: 0, state: "ended", closing: {} };
    const select = (out: { spec: string; phase: string }[], slots = 1) => selectWork({ world: f.world, run: parseRunFile(f.read()),
      unread: [], projectDir: f.root, deps: f.deps, scope: { spec }, paused: false, closed: closedWork({ ok: true, value: [left] }, []), awaited: out.map(work => ({ ...work, reason: "still running" })), slots,
      holds: out.map(work => ({ source: "row", target: { kind: "execute", spec: work.spec, id: work.phase }, liveness: { kind: "running" } })) });
    const busy = [{ spec, phase: "2" }];
    expect(f.world.ready.map(row => row.phase)).toContain("3");
    expect(select(busy).edits.size).toBe(0);
    expect(select([], 0).edits.size).toBe(0);
    expect(select([]).edits.size).toBe(1);
    unlinkSync(marker);
    expect(select(busy).picks).toEqual([]);
    expect(select([]).picks).toEqual([{ spec, phase: "3", relaunch: true }]);
  } finally { tree.cleanup(); }
});

test("a remote blocker released between selection and saving wakes an empty crew once", async () => {
  const tree = crewTree();
  using shared = sharedOrigin();
  try {
    const f = fixture(tree);
    const blocker = heldClaim("remote", { spec, phase: "2", workspace: "/peer" });
    let held = true;
    const tick = async (release = false) => {
      const world = selectionWorld({ ...f.inputs, claims: held ? [blocker] : [],
        claimSample: { local: [], remote: held ? [{ claim: blocker.claim, sha }] : [] },
      }, NOW);
      const { launch, ...ports } = tickPorts(world, []).fake;
      const run = () => crewTick(f.root, ["--spec", spec], f.deps, ports);
      if (!release) return run();
      const choose = selection.selectWork;
      const barrier = spyOn(selection, "selectWork").mockImplementationOnce(input => {
        const result = choose(input);
        held = false;
        return result;
      });
      try { return await run(); } finally { barrier.mockRestore(); }
    };
    const path = join(f.root, ".git/spec-board/crew/run-alpha.md");
    const clock = fakeClock();
    const sha = shared.origin.take("peer", spec, "2")!.sha;
    const wait = () => {
      if (!held) shared.origin.free(spec, "2");
      return crewWait(f.root, ["--controller", controllerToken(f.read()), "--timeout", "20s"],
        waitDeps(f.root, { runner: stubRunner([[["git", "rev-parse"], { stdout: join(f.root, ".git") }]]), clock, upkeep: shared.upkeep(clock) }));
    };
    await tick();
    expect(f.sends()).toHaveLength(0);
    expect(await wait()).toBe("heartbeat");
    await tick(true);
    expect(held).toBeFalse();
    expect(f.sends()).toHaveLength(0);
    const saved = readFileSync(path, "utf8");
    expect(await wait()).toBe("alpha 2 remote ownership cleared");
    expect(await wait()).toBe("alpha 2 remote ownership cleared");
    expect(f.read()).toBe(saved);
    await tick();
    await tick();
    expect(f.sends()).toHaveLength(1);
  } finally { tree.cleanup(); }
});
