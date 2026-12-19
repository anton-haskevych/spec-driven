import { expect, test } from "bun:test";
import { readFileSync, realpathSync } from "node:fs";
import { directCrew } from "../commands/crew/controller";
import { crewStart } from "../commands/crew/overseer";
import { ordinaryRequest } from "../runtime/codex/invocation";
import { crewRequest } from "../runtime/codex/ordinary-crew";
import { crewTick } from "../commands/crew/tick";
import { controllerToken, parseRunFile } from "../crew/run-state";
import { fastCrewDeps } from "./crew-fake-deps";
import { crewTree, OWN, tickPorts } from "./crew-tick-fast";
import { liveSession } from "./factories";

test("one successor wins and a returning owner cannot use the previous decision or tick", async () => {
  const tree = crewTree();
  try {
    const root = realpathSync(tree.root);
    const path = tree.run({ spec: "alpha" });
    const read = () => readFileSync(path, "utf8");
    const args = ["--spec", "alpha"];
    const actor = (sessionId: string) => fastCrewDeps(root, { env: { CLAUDE_CODE_SESSION_ID: sessionId },
      sessions: [liveSession({ sessionId, status: "busy", cwd: root })] });
    const take = (id: string, seen: string) => crewStart(root, [...args, "--from", seen], actor(id));
    const initial = controllerToken(read());
    const raced = await Promise.all(["second", "third"].map(id => take(id, initial)));
    expect(raced.filter(s => s.includes("taken over"))).toHaveLength(1);
    const successor = parseRunFile(read()).overseer!;
    expect(["second", "third"]).toContain(successor);
    const seen = controllerToken(read());
    const calls: string[][] = [];
    const answer = (id: string, token: string) => directCrew(root, [...args, token, "question", "answer", "alpha", "q1", "later"],
      actor(id), async command => { calls.push(command); return "answered"; });
    expect(await answer(OWN, initial)).toContain("changed");
    expect(await take(OWN, seen)).toContain("taken over");
    const before = read();
    expect(await answer(OWN, initial)).toContain("changed");
    const { fake, calls: effects } = tickPorts({}, []);
    const observe = fake.world;
    fake.world = async () => { throw Error("reached board sync"); };
    const tick = (id: string, token: string) => {
      const argv = ["spec", "oversee alpha", "sha256:" + "a".repeat(64), "--", "crew", "tick", "alpha", "--controller", token, "--no-launch"];
      return crewTick(root, crewRequest(ordinaryRequest(argv, root)).args.slice(2), actor(id), fake);
    };
    expect(await tick(OWN, initial)).toContain("changed");
    expect(await tick(successor, controllerToken(before))).toContain("changed");
    expect(effects).toEqual({ stopped: [], launched: [] });
    expect(read()).toBe(before);
    expect(calls).toEqual([]);
    expect(await answer(OWN, controllerToken(before))).toBe("answered");
    expect(calls).toHaveLength(1);
    fake.world = observe;
    expect(await tick(OWN, controllerToken(before))).toContain("0 launched");
  } finally { tree.cleanup(); }
});

test("a transfer cannot cross an in-flight controller effect, even with explicit force", async () => {
  const tree = crewTree();
  const gate = Promise.withResolvers<void>();
  try {
    const root = realpathSync(tree.root);
    const deps = (id: string) => fastCrewDeps(root, { env: { CLAUDE_CODE_SESSION_ID: id },
      sessions: [OWN, "next"].map(sessionId => liveSession({ sessionId, status: "busy", cwd: root })) });
    await crewStart(root, [], deps(OWN));
    const path = root + "/.git/spec-board/crew/run.md";
    const before = readFileSync(path, "utf8");
    const take = () => crewStart(root, ["--replace", controllerToken(before)], deps("next"));
    const { fake } = tickPorts({}, []);
    const observe = fake.world;
    fake.world = async () => { await gate.promise; return observe(); };
    const pending = crewTick(root, [], deps(OWN), fake);
    try {
      expect(await take()).toContain("changed");
      expect(readFileSync(path, "utf8")).toBe(before);
    } finally { gate.resolve(); await pending; }
    expect(await take()).toContain("taken over");
  } finally { tree.cleanup(); }
});
