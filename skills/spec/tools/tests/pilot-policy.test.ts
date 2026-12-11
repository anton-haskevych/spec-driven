import { expect, test } from "bun:test";
import { pilotAllows, pilotCommandRefusal, type LocalPilot } from "../runtime/workflow-capabilities";
import { runCodexEntry } from "../runtime/codex/entry";
import { run } from "../spec";

const target = { kind: "local-pilot", spec: "checkout", phase: "2" } as const;
const tick = ["phase", "tick", "checkout", "2", "#1"];
const add = ["lessons", "add", "total.md", "checkout"];
const execute = ["context", "execute", "checkout", "2"];

test.each(["status", "resume"] as const)("%s never grants writes or execution on its own", async (mode) => {
  const workflow: LocalPilot = { ...target, mode };
  for (const command of [tick, add, execute, ["phase", "note", "checkout", "2", "--clear"]]) {
    expect(pilotCommandRefusal(command, workflow)).toContain("local-pilot");
    const unexpected = () => { throw new Error("unexpected dispatch"); };
    expect(await run(command, "/missing", { workflow, context: { run: unexpected } })).toContain("local-pilot");
    const result = await runCodexEntry({
      request: { mode, name: "checkout", hint: "2" }, command, cwd: "/", legacyProjectDir: "/", revision: "test",
    }, {
      assets: { root: "/", version: "1", revision: "test" }, runner: { run: unexpected },
      env: {}, now: unexpected, observe: unexpected,
    });
    expect(result).toMatchObject({ ok: false, reason: expect.stringContaining("local-pilot") });
  }
});

test("confirmed resume can execute only its bound phase, update and handoff retain their own authority", () => {
  const confirmed: LocalPilot = { ...target, mode: "resume", confirmed: true };
  for (const command of [execute, tick, add]) expect(pilotCommandRefusal(command, confirmed)).toBeUndefined();
  expect(pilotCommandRefusal(["context", "execute", "checkout", "3"], confirmed)).toContain("local-pilot");
  for (const mode of ["update", "handoff"] as const) {
    const pilot = { ...target, mode };
    expect(pilotCommandRefusal(["context", "resume", "checkout", "2"], pilot)).toBeUndefined();
    expect(pilotCommandRefusal(execute, pilot)).toContain("local-pilot");
    expect(pilotCommandRefusal(tick, pilot)).toBeUndefined();
  }
});

test("gate targets and write operands must be unambiguous", () => {
  const pilot: LocalPilot = { ...target, mode: "execute" };
  for (const cmd of [["gates", "other"], ["gates", "--name"], ["gates", "checkout", "other"],
    [...tick, "extra"], [...tick, "--evidence", "a", "--evidence", "b"], [...add, "other"],
    ["phase", "note", "checkout", "2", "--file", "a", "--clear"]]) {
    expect(pilotCommandRefusal(cmd, pilot), cmd.join(" ")).toContain("local-pilot");
  }
  for (const cmd of [["gates", "checkout"], ["gates", "--name", "quick", "slow"], [...add, "--summary", "summary"],
    [...tick, "--evidence", "approved"], ["phase", "note", "checkout", "2", "--file", "note.md"]]) {
    expect(pilotCommandRefusal(cmd, pilot)).toBeUndefined();
  }
});

test("automatic operations and proposed next steps have no implicit managed authority", () => {
  for (const mode of ["status", "resume", "execute", "update", "handoff"] as const) {
    const pilot = { ...target, mode };
    for (const step of ["planning", "review", "hooks", "join", "publication", "launch", "cleanup", "unknown"]) {
      expect(pilotAllows(pilot, step)).toBe(false);
    }
    expect(pilotAllows(pilot, "implement")).toBe(mode === "execute");
    expect(pilotAllows(pilot, "commit")).toBe(mode !== "status" && mode !== "resume");
  }
});
