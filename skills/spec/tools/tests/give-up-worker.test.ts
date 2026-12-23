import { afterEach, expect, test } from "bun:test";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { giveUpWorker } from "../commands/crew/give-up-worker";
import type { Worker } from "../crew/rules/crews";
import { NOW } from "./board-factories";
import { crewInHub, type CrewInHub } from "./crew-in-hub";
import { claim } from "./factories";

let crew: CrewInHub | undefined;
afterEach(() => { crew?.cleanup(); crew = undefined; });

// A Codex session that took phase 1 by itself and that nobody can read any more. Its old file had no time, so it is from now.
async function unreadable(row: Partial<Worker> | "no row" = {}) {
  const f = crew = await crewInHub();
  const { project } = f.runs()[0]!;
  if (row !== "no row") f.add({ workers: [{ id: "lost", project, host: "codex", kind: "execute", spec: "alpha", target: "1", title: "alpha execute 1", madeAt: 1, sentAt: NOW.getTime(), state: "started", slot: 1, cwd: f.lane, session: "codex-t1", thread: "t1", ...row }] });
  const file = join(f.common, "spec-board/claims/alpha#1.json");
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(claim({ spec: "alpha", phase: "1", sessionId: row === "no row" ? "codex-t1" : row.session ?? "codex-t1", workspace: f.lane })));
  const lost = () => f.workers().find(({ session }) => session === "codex-t1");
  return { ...f, lost, isClaimed: () => existsSync(file), giveUp: (words = "execute alpha 1") => giveUpWorker(f.root, words.split(" "), f.crews, f.deps) };
}
const FREE = "crew give-up: phase 1 of alpha is free again, with its slot and its folder. A running crew starts what is left of it on its next tick";

test.each(["a row", "only a claim"])("a session nobody can read, known by %s, gives everything back when the user says that it is over", async (known) => {
  const f = await unreadable(known === "a row" ? {} : "no row");
  expect(await f.tick()).not.toContain("Launched");
  if (known === "a row") expect(await f.session("next").enter("1")).toEndWith("Only on their yes: crew give-up execute alpha 1");
  expect(await f.giveUp()).toBe(FREE);
  expect(f.lost()).toMatchObject({ state: "ended", leftWhy: "given up, because the user said that it is over" });
  expect(f.isClaimed()).toBeFalse();
  expect(await f.tick()).toContain("Launched: background dead0001 · alpha execute 1");
  expect(await f.giveUp("execute alpha 7")).toBe("crew give-up: nobody is on phase 7 of alpha");
});

test("a claim that origin doesn't take back stays, and the next tick goes on with it", async () => {
  const f = await unreadable();
  const { run } = f.deps.runner;
  f.deps.runner.run = (argv, options) => {
    if (argv.join(" ") === "git remote get-url origin") return { code: 0, stdout: "git@example.org:alpha.git", stderr: "" };
    return argv.some((word) => word.startsWith("refs/spec-board-remote")) ? { code: 1, stdout: "", stderr: "" } : run(argv, options);
  };
  f.git.offline = true;
  const said = await f.giveUp();
  expect(said).toContain("Its slot and its folder are free. Its claim is still there");
  expect(said).toContain("origin did not say who holds its claim");
  expect([f.lost()?.state, f.isClaimed()]).toEqual(["ended", true]);
  f.deps.runner.run = run;
  await f.tick();
  expect(f.isClaimed()).toBeFalse();
});

test("nobody is given up who still runs, may just be starting, or only looks silent from here", async () => {
  const before = async (row: Partial<Worker>, prepare: (f: CrewInHub) => void = () => {}) => {
    crew?.cleanup();
    const f = await unreadable(row);
    prepare(f);
    const rows = f.workers();
    const said = await f.giveUp();
    expect(f.workers()).toEqual(rows);
    expect(f.isClaimed()).toBeTrue();
    return said;
  };
  const inClaude: Partial<Worker> = { host: "claude", session: "ses-1" };
  expect(await before(inClaude, (f) => f.session("ses-1"))).toBe("crew give-up: the worker on phase 1 of alpha is still running. Close session ses-1 first");
  expect(await before({ state: "starting", madeAt: NOW.getTime(), session: undefined, thread: undefined })).toBe("crew give-up: the worker on phase 1 of alpha is just starting. Look again in a few minutes");
  // This session doesn't see itself either.
  expect(await before(inClaude, (f) => { f.processes.length = 0; })).toBe("crew give-up: the Claude session list does not show this session, so it can't tell who else runs. Try from another session");
});
