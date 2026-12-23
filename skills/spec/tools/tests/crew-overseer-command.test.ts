import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { SETTINGS_FILE } from "../playbook/settings";
import { crewOverseer, crewStart } from "../commands/crew/overseer";
import { controllerToken, parseRunFile, withState } from "../crew/run-state";
import { boardInputs, specFixture } from "./board-factories";
import { phaseState, heldClaim, liveSession } from "./factories";
import { fastCrewDeps } from "./crew-fake-deps";
import { createTree, type Tree } from "./tree";

const OWN = "48777164-0d07-4950-a27e-f5187ba29739";
const TAB = "4efef1e3-0f75-4623-beeb-95b1e6509824";
const env = { CLAUDE_CODE_SESSION_ID: OWN };

describe("crew overseer / crew start", () => {
  let tree: Tree;
  beforeEach(() => { tree = createTree("crew-start-"); });
  afterEach(() => tree.cleanup());
  const runPath = () => join(tree.root, ".git", "spec-board", "crew", "run.md");
  const crewDeps = (overrides: Parameters<typeof fastCrewDeps>[1] = {}) =>
    fastCrewDeps(realpathSync(tree.root), { env, ...overrides });

  test("a concurrent start during branch preparation retains the other controller", async () => {
    const path = join(dirname(runPath()), "run-alpha.md");
    const other = "overseer: peer";
    const output = await crewStart(tree.root, ["--spec", "alpha"], crewDeps(), async () => {
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, other);
      return { ok: true, lines: [] };
    });
    expect(output).toContain("changed");
    expect(readFileSync(path, "utf8")).toBe(other);
  });

  test("with no run yet it is this session's; start writes the run with this id and the caps", async () => {
    expect(await crewOverseer(tree.root, [], crewDeps())).toBe("Overseer: this session");
    expect(await crewStart(tree.root, ["--workers", "2", "--babysitters", "1"], crewDeps())).toEndWith("Crew: started for spec-tests · overseer " + OWN + " · 2 workers, 1 babysitters");
    const before = readFileSync(runPath());
    const status = await crewOverseer(tree.root, [], crewDeps());
    expect(status).toContain("no verified progress");
    expect(status).toContain("next check unavailable");
    expect(readFileSync(runPath())).toEqual(before);
    expect(parseRunFile(readFileSync(runPath(), "utf8"))).toMatchObject({ overseer: OWN, runner: "spec-tests", state: "running", caps: { workers: 2, babysitters: 1 } });
  });

  test("a new run takes its caps from settings crew:, and a flag beats the setting", async () => {
    const settings = join(tree.root, SETTINGS_FILE);
    mkdirSync(dirname(settings), { recursive: true });
    writeFileSync(settings, "---\ncrew:\n  workers: 5\n  babysitters: 1\n---\n");
    expect(await crewStart(tree.root, ["--babysitters", "0"], crewDeps())).toEndWith(`Crew: started for spec-tests · overseer ${OWN} · 5 workers, 0 babysitters`);
  });

  test("a resumed overseer whose old tab parked into it takes its own run over", async () => {
    await crewStart(tree.root, [], crewDeps({ env: { CLAUDE_CODE_SESSION_ID: TAB } }));
    const sessions = [liveSession({ sessionId: TAB, parkedJobId: "48777164" }), liveSession({ sessionId: OWN, cwd: tree.root, status: "busy" })];
    expect(await crewOverseer(tree.root, [], crewDeps({ sessions }))).toEndWith(`Overseer: ${TAB} (parked into this session)`);
    expect(await crewStart(tree.root, ["--from", controllerToken(readFileSync(runPath(), "utf8"))], crewDeps({ sessions }))).toEndWith(`Crew: taken over from ${TAB} for spec-tests · overseer ${OWN} · 3 workers, 2 babysitters`);
    expect(parseRunFile(readFileSync(runPath(), "utf8")).overseer).toBe(OWN);
  });

  test("no git user.name: start refuses and writes no run", async () => {
    expect(await crewStart(tree.root, [], crewDeps({ gitAnswers: [
      [["git", "-c", "user.useConfigOnly=true", "-c", "user.email=spec-driven@invalid", "var", "GIT_AUTHOR_IDENT"], { code: 128 }],
    ] }))).toBe("crew start: can't tell who you are; set git user.name, then start again");
    expect(existsSync(runPath())).toBe(false);
  });

  test("a parked takeover preserves the original runner", async () => {
    await crewStart(tree.root, [], crewDeps({ env: { CLAUDE_CODE_SESSION_ID: TAB } }));
    writeFileSync(runPath(), readFileSync(runPath(), "utf8").replace(/^runner: .*$/m, "runner: taras-korpach"));
    const sessions = [liveSession({ sessionId: TAB, parkedJobId: "48777164" }), liveSession({ sessionId: OWN, cwd: tree.root, status: "busy" })];
    expect(await crewStart(tree.root, ["--from", controllerToken(readFileSync(runPath(), "utf8"))], crewDeps({ sessions }))).toEndWith(`Crew: taken over from ${TAB} for taras-korpach · overseer ${OWN} · 3 workers, 2 babysitters`);
    expect(parseRunFile(readFileSync(runPath(), "utf8")).runner).toBe("taras-korpach");
  });

  test("the successor sees saved work and earlier decisions even when the prior chat cannot reply", async () => {
    const path = join(dirname(runPath()), "run-alpha.md");
    const args = ["--spec", "alpha"];
    const owner = crewDeps({ env: { CLAUDE_CODE_SESSION_ID: TAB } });
    await crewStart(tree.root, args, owner, async () => ({ ok: true, lines: [] }));
    const before = readFileSync(path, "utf8") + "- pending review\n";
    writeFileSync(path, before);
    const spec = specFixture("alpha", { phases: [phaseState()] });
    spec.state.inFlight = [{ file: "phase-1.md", text: "Keep both discounts" }];
    const board = boardInputs([spec], { claims: [heldClaim("live")] });
    const deps = crewDeps({ claudeHome: tree.root, observeBoard: async () => ({ ok: true, value: board }) });
    const status = () => crewOverseer(tree.root, args, deps);
    const missing = await status();
    for (const fact of ["pending review", "Keep both discounts", "session-1", "History unavailable"])
      expect(missing).toContain(fact);
    const file = tree.write("projects/repo/" + TAB + ".jsonl", ["Do not ship", "Check totals"].map(content =>
      JSON.stringify({ type: "user", cwd: tree.root, sessionId: TAB, message: { content } })).join("\n"));
    const history = readFileSync(file);
    const report = await status();
    expect(report).toContain("Do not ship");
    expect(report).toContain("Check totals");
    expect(readFileSync(file)).toEqual(history);
    expect(readFileSync(path, "utf8")).toEqual(before);
  });

  test("idle is observable without transferring the run", async () => {
    await crewStart(tree.root, [], crewDeps({ env: { CLAUDE_CODE_SESSION_ID: TAB } }));
    const before = readFileSync(runPath());
    const sessions = [liveSession({ cwd: tree.root, sessionId: OWN, status: "busy" }),
      liveSession({ cwd: tree.root, sessionId: TAB, status: "idle" })];
    expect(await crewOverseer(tree.root, [], crewDeps({ sessions }))).toContain("idle overseer " + TAB);
    expect(readFileSync(runPath())).toEqual(before);
  });

  test("taking over a paused named run after final merge never recreates the branch", async () => {
    const args = ["--spec", "alpha"];
    const path = join(dirname(runPath()), "run-alpha.md");
    const start = async () => ({ ok: true, lines: [] });
    await crewStart(tree.root, [...args, "--workers", "5"], crewDeps({ env: { CLAUDE_CODE_SESSION_ID: TAB } }), start);
    const prior = withState(readFileSync(path, "utf8"), "stood-down") + "- F held for review\n";
    writeFileSync(path, prior);
    const sessions = [liveSession({ cwd: tree.root, sessionId: OWN, status: "busy" }),
      liveSession({ cwd: tree.root, sessionId: TAB, status: "idle" })];
    const deps = crewDeps({ sessions });
    const observed = (await crewOverseer(tree.root, args, deps)).match(/Observed controller: (\S+)/)?.[1] ?? "";
    const transfer = (...flags: string[]) => crewStart(tree.root, [...args, ...flags], deps,
      async () => { throw Error("branch setup called"); });
    expect(await transfer("--from", observed)).toContain("taken over");
    const after = readFileSync(path, "utf8");
    expect(parseRunFile(after)).toMatchObject({ state: "stood-down", overseer: OWN, caps: { workers: 5 } });
    expect(after).toContain("- F held for review");
    expect(await transfer("--replace", observed)).toContain("changed");
    expect(readFileSync(path, "utf8")).toBe(after);
  });

  test("another live overseer: start refuses and writes nothing", async () => {
    await crewStart(tree.root, [], crewDeps({ env: { CLAUDE_CODE_SESSION_ID: TAB } }));
    const before = readFileSync(runPath(), "utf8");
    const sessions = [liveSession({ sessionId: TAB, status: "busy", cwd: tree.root, name: "repo oversee-crew" }),
      liveSession({ sessionId: OWN, status: "busy", cwd: tree.root })];
    expect(await crewStart(tree.root, ["--from", controllerToken(readFileSync(runPath(), "utf8"))], crewDeps({ sessions }))).toBe(`crew start: another live overseer ${TAB} · repo oversee-crew`);
    const seen = controllerToken(before);
    const move = (flag: string) => crewStart(tree.root, [flag, seen], crewDeps({ sessions }));
    expect(await move("--from")).toContain("live overseer");
    expect(readFileSync(runPath(), "utf8")).toBe(before);
    expect(await move("--replace")).toContain("taken over");
    expect(parseRunFile(readFileSync(runPath(), "utf8")).overseer).toBe(OWN);
  });

  test("unreadable sessions: no take-over", async () => {
    await crewStart(tree.root, [], crewDeps({ env: { CLAUDE_CODE_SESSION_ID: TAB } }));
    const blind = crewDeps({ liveSessions: () => ({ ok: false, reason: "no sessions" }) });
    expect(await crewOverseer(tree.root, [], blind)).toBe("crew overseer: can't read sessions (no sessions); not taking over");
  });

  test("start records the claude version when it answers", async () => {
    await crewStart(tree.root, [], crewDeps({ claude: [[["claude", "--version"], { stdout: "2.1.296 (Claude Code)\n" }]] }));
    expect(readFileSync(runPath(), "utf8")).toContain("cli: 2.1.296");
  });

  test("bad caps are a usage line", async () => {
    expect(await crewStart(tree.root, ["--workers", "zero"], crewDeps())).toStartWith("usage: crew start");
  });
});
