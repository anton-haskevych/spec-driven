import { realpathSync } from "node:fs";
import { expect, test } from "bun:test";
import { releaseBackground } from "../crew/background-admission";
import { crewStart } from "../commands/crew/overseer";
import { crewLaunch } from "../commands/crew/launch";
import { runFileStore } from "../crew/deps";
import { parseRunFile, withLaunched } from "../crew/run-state";
import { participant } from "../crew/machine-participants";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import { withCrewHost, type CrewHost } from "../runtime/crew-host";
import { boardWriter } from "../sessions/board-writer";
import { ownSessionId } from "../sessions/own";
import { fastCrewDeps } from "./crew-fake-deps";
import { createTree } from "./tree";
import { mkdirSync } from "node:fs";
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
  const calls: string[] = [];
  let archived = false;
  const host: CrewHost = {
    own: ref, revision: "sha256:" + "a".repeat(64), sessions: [], agents: () => ({ ok: true, value: [] }),
    async refresh() {}, async archive() { return archived; },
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
  const deps = fastCrewDeps(repo.dir, { env, machine: { host: "mac", directory: () => directory, automatic: true } });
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
      const close = () => releaseBackground(file.value, deps, text, { entry, agents: [{
        sessionId: id, cwd: lane, name: entry.title, id: entry.id, state: "done", kind: "background",
      }] });
      expect(await close()).toBe(false);
      archived = true;
      expect(await close()).toBe(true);
      expect(participant(realpathSync(join(repo.dir, ".git")))?.workers).toEqual([]);
      file.value.write(withLaunched(text, []));
    });
    expect(ownSessionId(env)).toBeUndefined();
    const claude = fastCrewDeps(repo.dir, { env: { CLAUDE_CODE_SESSION_ID: "returned" }, machine: deps.machine,
      claude: [[["claude", "--version"], { stdout: "2.0" }], [["claude", "--bg"], { stdout: "backgrounded · a12 · beta execute 1" }]] });
    await crewStart(repo.dir, ["--spec", "beta"], claude, async () => ({ ok: true, lines: [] }));
    expect(await crewLaunch(repo.dir, ["execute", "beta", "1"], claude, async () =>
      ({ ok: true, value: { kind: "found", branch: "feat/beta-pr-a", path: lane } }))).toContain("Launched: background a12");
  } finally { tree.cleanup(); }
});
