import { expect, test } from "bun:test";
import { readFileSync, realpathSync, writeFileSync } from "node:fs";
import { crewStart } from "../commands/crew/overseer";
import { liveSession } from "./factories";
import { crewLaunch } from "../commands/crew/launch";
import { setPaused } from "../commands/crew/pause";
import { controllerToken, parseRunFile, withState } from "../crew/run-state";
import { withCrewHost, type CrewHost } from "../runtime/crew-host";
import { LOCAL_CODEX } from "../runtime/sessions";
import { fastCrewDeps } from "./crew-fake-deps";
import { crewTree, env, OWN } from "./crew-tick-fast";

test.each(["codex", "claude"])("only the selected run resumes with both files present on %s", async runtime => {
  const tree = crewTree();
  try {
    const root = realpathSync(tree.root);
    const overseer = runtime === "codex" ? "codex-" + OWN : OWN;
    const deps = fastCrewDeps(root, { env: runtime === "codex" ? { CODEX_THREAD_ID: OWN } : env });
    const board = tree.run({ overseer });
    const prior = runtime === "codex" ? "codex-prior" : "prior";
    deps.liveSessions = () => ({ ok: true, value: [liveSession({ sessionId: prior, cwd: root, status: "idle" }),
      liveSession({ sessionId: overseer, cwd: root, status: "busy" })] });
    const path = tree.run({ overseer: prior, spec: "alpha" });
    const read = (file: string) => readFileSync(file, "utf8");
    const paused = withState(read(path), "stood-down").replace("## Stood down", "## Stood down\n- alpha 1 · tree /work · paused");
    writeFileSync(path, paused);
    const observed = controllerToken(paused);
    const before = read(board);
    const check = async () => {
      expect(await crewStart(root, ["--spec", "alpha", "--from", observed], deps)).toContain("taken over");
      const moved = read(path);
      expect(parseRunFile(moved)).toMatchObject({ state: "stood-down", overseer });
      const token = controllerToken(moved);
      let placements = 0;
      await crewLaunch(root, ["babysit", "alpha", "A", "--controller", token], deps, async () => {
        placements++;
        return { ok: false, reason: "unexpected" };
      });
      expect(placements).toBe(0);
      expect(await setPaused(root, "resume", ["--controller", token], deps)).toContain("changed");
      expect(read(path)).toBe(moved);
      expect(await setPaused(root, "resume", ["--spec", "alpha", "--controller", token], deps)).toContain("running");
      expect(parseRunFile(read(path)).state).toBe("running");
      expect(read(path)).toContain("tree /work");
      expect(read(board)).toBe(before);
    };
    if (runtime === "claude") await check();
    else {
      const host: CrewHost = {
        own: { source: LOCAL_CODEX, id: OWN }, sessions: [], revision: "test",
        agents: () => ({ ok: true, value: [] }), refresh: async () => {}, lastTurn: () => undefined,
        confirm: async () => false, launch: async () => { throw Error("unexpected launch"); },
      };
      await withCrewHost(host, check);
    }
  } finally { tree.cleanup(); }
});
