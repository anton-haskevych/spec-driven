import { expect, test } from "bun:test";
import { readFileSync, realpathSync, writeFileSync } from "node:fs";
import { runIdentity } from "../crew/background-admission";
import { ordinaryRequest } from "../runtime/codex/invocation";
import { crewRequest } from "../runtime/codex/ordinary-crew";
import { crewOverseer, crewStart } from "../commands/crew/overseer";
import { liveSession } from "./factories";
import { crewLaunch } from "../commands/crew/launch";
import { setPaused } from "../commands/crew/pause";
import { controllerToken, parseRunFile, withState } from "../crew/run-state";
import { withSessionHost, type CrewHost } from "../runtime/crew-host";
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
    const path = tree.run({ overseer: prior, spec: "alpha", workers: 3, launched: [
      { id: "first", title: "alpha execute 1", at: "t0" }, { id: "second", title: "alpha execute 2", at: "t1" },
    ] });
    const read = (file: string) => readFileSync(file, "utf8");
    const paused = withState(read(path), "stood-down").replace("## Stood down", "## Stood down\n- alpha 1 · tree /work · paused");
    writeFileSync(path, paused);
    const observed = controllerToken(paused);
    const before = read(board);
    const check = async () => {
      const generation = () => runIdentity({ path, read: () => read(path), write: () => { throw Error("unexpected write"); } },
        read(path), "mac")?.generation;
      const original = generation();
      expect(original).toBeDefined();
      if (runtime === "codex") {
        const caller = liveSession({ sessionId: overseer, cwd: root, status: "busy" });
        deps.liveSessions = () => ({ ok: true, value: [caller] });
        deps.observeBoard = async () => ({ ok: false, reason: "offline" });
        const route = (...args: string[]) => crewRequest(ordinaryRequest(
          ["spec", "oversee alpha", "sha256:" + "a".repeat(64), "--", "crew", ...args], root)).args.slice(2);
        const scope = ["--spec", "alpha"];
        const report = await crewOverseer(root, route("overseer", ...scope), deps);
        expect(report).toContain("Observed controller: " + observed);
        expect(await crewStart(root, route("start", ...scope, "--from", observed), deps)).toContain("unknown");
        expect(read(path)).toBe(paused);
        expect(await crewStart(root, route("start", ...scope, "--replace", observed), deps)).toContain("taken over");
        expect(() => route("handoff", "--spec", "other", "--controller", observed)).toThrow();
      } else {
        expect(await crewStart(root, ["--spec", "alpha", "--from", observed], deps)).toContain("taken over");
      }
      expect(generation()).toBe(original);
      const moved = read(path);
      expect(parseRunFile(moved)).toMatchObject({ state: "stood-down", overseer, controllerMachine: "mac", transferred: true,
        launched: parseRunFile(paused).launched, caps: parseRunFile(paused).caps });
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
      await withSessionHost(host, check);
    }
  } finally { tree.cleanup(); }
});
