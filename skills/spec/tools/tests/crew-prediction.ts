import { expect } from "bun:test";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { planMemoryForSession } from "../plan/plan-version";
import { LOCAL_CODEX } from "../runtime/sessions";

export async function checkPrediction(cwd: string, home: string, git: (...args: string[]) => string,
  frames: string[], invoke: (dir: string, id: string, request: string, args: string[]) => Promise<string>, parallel: boolean) {
  const memory = planMemoryForSession({ source: LOCAL_CODEX, id: "controller" }, home);
  memory.show("alpha", { version: 0, phases: [] });
  const dir = join(cwd, ".git/spec-board");
  function files(path: string): string[] {
    if (!existsSync(path)) return [];
    return readdirSync(path, { withFileTypes: true }).flatMap(entry => {
      const file = join(path, entry.name);
      return entry.isDirectory() ? files(file) : [file, readFileSync(file, "utf8")];
    });
  }
  const snapshot = () => [
    git("status", "--porcelain"), git("branch", "--list"), git("ls-remote", "origin"),
    ...files(join(dir, "crew")), ...files(join(dir, "claims")), ...files(join(home, ".spec-driven")),
    memory.shown("alpha"), [...frames],
  ];
  const before = snapshot();
  const command = (...args: string[]) => invoke(cwd, "controller", "oversee-crew alpha", args);
  const answer = await command("ready", "alpha", "--order");
  expect(snapshot()).toEqual(before);
  expect(answer).toContain("Crew picks " + (parallel ? "1, 2" : "1") + " ·");
}
