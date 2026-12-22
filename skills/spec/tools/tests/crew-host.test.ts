import { boardInputs, specFixture } from "./board-factories";
import { phaseEdges, phaseState } from "./factories";
import { realpathSync } from "node:fs";
import { expect, test } from "bun:test";
import { releaseBackground, admitBackground } from "../crew/background-admission";
import { crewStart } from "../commands/crew/overseer";
import { crewLaunch } from "../commands/crew/launch";
import { runFileStore } from "../crew/deps";
import { beginRetirement, interruptedRetirement } from "../crew/retirement";
import { runIdentity } from "../crew/background-admission";
import { parseRunFile, withLaunched } from "../crew/run-state";
import { requestContinuation, requestsContinuation } from "../crew/pickup-evidence";
import { pickupFor } from "../crew/pickup";
import { dispatchLegacy } from "../runtime/legacy-writer";
import { participant } from "../crew/machine-participants";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import { startIndependent, releaseIndependent } from "../crew/independent";
import { agent, env as claudeEnv, OWN } from "./crew-tick-fast";
import { newRunFile } from "../crew/run-state";
import { withCrewHost, withSessionHost, type CrewHost } from "../runtime/crew-host";
import { boardWriter } from "../sessions/board-writer";
import { ownSessionId } from "../sessions/own";
import { fastCrewDeps } from "./crew-fake-deps";
import { createTree } from "./tree";
import { mkdirSync, rmdirSync } from "node:fs";
import { enrolled } from "./machine-fixture";
import { CLAUDE_CODE_SOURCE } from "../sessions/own";
import { machineIndex } from "../crew/machine-index";
import { join } from "node:path";

test("the same start and launch use the bound native identity, branch starter, place and worker", async () => {
  const tree = createTree("crew-host-");
  const repo = { dir: realpathSync(tree.root) };
  mkdirSync(join(repo.dir, ".git"));
  const lane = join(repo.dir, "lane");
  const env = { CODEX_THREAD_ID: crypto.randomUUID() };
  const ref = { source: LOCAL_CODEX, id: env.CODEX_THREAD_ID };
  const id = crypto.randomUUID();
  const observe = (name: string) => async () => ({ ok: true as const, value: boardInputs([
    specFixture(name, { phases: [phaseState({ edges: phaseEdges({ pr: "A" }) })] }),
  ], { sessions: { ok: true, value: [] } }) });
  const calls: string[] = [];
  let confirmed = false;
  const host: CrewHost = {
    own: ref, revision: "sha256:" + "a".repeat(64), sessions: [], agents: () => ({ ok: true, value: [] }),
    async refresh() {}, async confirm() { return confirmed; },
    lastTurn: () => undefined,
    async launch({ cwd, title, brief }) {
      expect(cwd).toBe(lane);
      expect(brief).toContain("Spec alpha");
      calls.push(title);
      return { ok: true, value: { id: "codex-" + id, name: title, thread: id, turn: "one" } };
    },
  };
  const directory = join(repo.dir, ".metadata");
  mkdirSync(directory);
  const common = join(repo.dir, ".git");
  enrolled(directory, [common], [CLAUDE_CODE_SOURCE]);
  const deps = fastCrewDeps(repo.dir, { env, observeBoard: observe("alpha"),
    gitAnswers: [[["git", "rev-parse", "--verify", "--quiet", "refs/remotes/origin/feat/alpha-pr-a"], { code: 1 }]],
    machine: { host: "mac", directory: () => directory, automatic: true } });
  try {
    await withCrewHost(host, async () => {
      expect(boardWriter({ env }).ref).toEqual(ref);
      expect(ownSessionId(env)).toBe("codex-" + ref.id);
      expect(await crewStart(repo.dir, ["--spec", "alpha"], deps, async (_, spec) => {
        calls.push(spec);
        return { ok: true, lines: [] };
      })).toContain("Crew: started");
      const launched = await crewLaunch(repo.dir, ["execute", "alpha", "1"], deps, async () =>
        ({ ok: true, value: { kind: "found", branch: "feat/alpha-pr-a", path: lane } }));
      expect(launched).toContain("Launched: background codex-" + id);
      expect(machineIndex(directory)?.configured).toEqual([CLAUDE_CODE_SOURCE, LOCAL_CODEX]);
      expect(calls).toEqual(["alpha", "alpha execute 1"]);
      const file = runFileStore(repo.dir, deps.runner, "alpha");
      expect(file.ok && parseRunFile(file.value.read()!).launched[0]?.id).toBe("codex-" + id);
      expect(participant(realpathSync(join(repo.dir, ".git")))?.workers[0]).toMatchObject({
        state: "owned", handle: { session: { source: LOCAL_CODEX, id }, turn: "one" },
      });
      if (!file.ok) throw Error(file.reason);
      const text = file.value.read()!;
      const entry = parseRunFile(text).launched[0]!;
      mkdirSync(lane);
      const worker = participant(common)?.workers[0];
      if (worker?.state !== "owned") throw Error("missing worker");
      const args = ["context", "execute", "alpha", "1"];
      const r = worker.handle.reservation;
      const head = deps.runner.run(["git", "rev-parse", "HEAD"], { cwd: lane }).stdout.trim();
      await withCrewHost({ ...host, own: worker.handle.session }, async () => {
        const caller = { ...deps, env: { CODEX_THREAD_ID: id } };
        expect(requestContinuation(lane, "alpha", "2", caller)).toBeFalse();
        expect(requestContinuation(lane, "alpha", "1", caller)).toBeTrue();
        expect(requestsContinuation(r, head)).toBeTrue();
        expect(requestsContinuation(r, "other")).toBeFalse();
        expect(requestsContinuation({ ...r, launchKey: "later" }, head)).toBeFalse();
      });
      const resume = Promise.withResolvers<string>();
      const picking = Promise.withResolvers<void>();
      const pending = withCrewHost({ ...host, own: worker.handle.session }, () => {
        const pickup = pickupFor(lane, args, { ...deps, env: { CODEX_THREAD_ID: id } }, worker.handle);
        return dispatchLegacy(lane, args, deps.runner, () => { picking.resolve(); return resume.promise; }, { refusal: "none", binding: pickup });
      });
      await Promise.race([picking.promise, pending]);
      const sibling = await admitBackground(file.value, deps, text, { kind: "execute", spec: "alpha", id: "2" });
      resume.resolve("complete");
      expect(await pending).toBe("complete");
      if (!sibling.ok) throw Error(sibling.reason);
      expect(await sibling.value.cancel()).toMatchObject({ ok: true });
      rmdirSync(lane);
      const close = (recheck?: () => boolean) => releaseBackground(file.value, deps, text, { entry, recheck, agents: [{
        sessionId: id, cwd: lane, name: entry.title, id: entry.id, state: "done", kind: "background",
      }] });
      expect(await close()).toMatchObject({ ok: false, reason: expect.stringContaining("shutdown") });
      const changed = structuredClone(worker);
      changed.handle.reservation.launchKey = "replacement";
      const intent = beginRetirement(text, changed, { entry, log: "late release", repeat: true });
      expect(interruptedRetirement(intent, runIdentity(file.value, text, "mac"))).toBeUndefined();
      expect(participant(common)?.workers).toEqual([worker]);
      const current = beginRetirement(text, worker, { entry, log: "recover", repeat: false });
      expect(interruptedRetirement(current, runIdentity(file.value, text, "mac"))).toBe(text);
      confirmed = true;
      expect(await close(() => false)).toMatchObject({ ok: false, reason: expect.stringContaining("published work changed") });
      expect(participant(common)?.workers).toEqual([worker]);
      expect(await close()).toMatchObject({ ok: true });
      expect(participant(realpathSync(join(repo.dir, ".git")))?.workers).toEqual([]);
      file.value.write(withLaunched(text, []));
    });
    expect(ownSessionId(env)).toBeUndefined();
    const claude = fastCrewDeps(repo.dir, { observeBoard: observe("beta"), env: { CLAUDE_CODE_SESSION_ID: "returned" }, machine: deps.machine,
      claude: [[["claude", "--version"], { stdout: "2.0" }], [["claude", "--bg"], { stdout: "backgrounded · a12 · beta execute 1" }]] });
    await crewStart(repo.dir, ["--spec", "beta"], claude, async () => ({ ok: true, lines: [] }));
    expect(await crewLaunch(repo.dir, ["execute", "beta", "1"], claude, async () =>
      ({ ok: true, value: { kind: "found", branch: "feat/beta-pr-a", path: lane } }))).toContain("Launched: background a12");
  } finally { tree.cleanup(); }
});

test.each(["codex", "claude"])("the sixth slot admits only one competing ordinary execution, %s first", async first => {
  const tree = createTree("mixed-start-");
  try {
    const cwd = realpathSync(tree.root);
    const common = join(cwd, ".git");
    mkdirSync(common);
    const machine = { automatic: true, host: "mac", directory: () => join(cwd, "machine") };
    const jobs = Array.from({ length: 5 }, (_, i) => agent(String(i), "blocked", "old execute " + (i + 1)));
    const agents = () => ({ ok: true as const, value: jobs });
    const own = { source: LOCAL_CODEX, id: crypto.randomUUID() };
    const native = fastCrewDeps(cwd, { env: { CODEX_THREAD_ID: own.id }, machine, agents });
    const claude = fastCrewDeps(cwd, { env: claudeEnv, machine, agents });
    const file = runFileStore(cwd, claude.runner);
    if (!file.ok) throw Error(file.reason);
    const run = newRunFile({ runner: "anton", started: "then", overseer: OWN, caps: { workers: 3, babysitters: 1 } });
    file.value.write(run);
    const host = { own, sessions: [], revision: "sha256:" + "c".repeat(64) };
    const direct = () => withSessionHost(host, () => startIndependent(cwd, native, "direct", "1", true));
    const crew = () => admitBackground(file.value, claude, run, { kind: "execute", spec: "team", id: "1" });
    const [winner, loser] = await Promise.all(first === "codex" ? [direct(), crew()] : [crew(), direct()]);
    if (!winner.ok) throw Error(winner.reason);
    expect(loser.ok).toBeFalse();
    const retry = first === "codex" ? crew : direct;
    expect(await retry()).toMatchObject({ ok: false, reason: expect.stringContaining("machine capacity reached") });
    if (first === "codex") {
      expect(await withSessionHost(host, () => releaseIndependent(cwd, native, "direct", ["1"]))).toBeTrue();
    } else expect(await winner.value?.cancel()).toMatchObject({ ok: true });
    expect((await retry()).ok).toBeTrue();
    expect(participant(common)?.workers).toHaveLength(1);
  } finally { tree.cleanup(); }
});
