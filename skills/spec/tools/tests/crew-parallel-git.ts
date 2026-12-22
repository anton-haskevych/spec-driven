import { expect } from "bun:test";
import { mkdirSync, readFileSync, realpathSync, watch, writeFileSync } from "node:fs";
import { join } from "node:path";
import { crewTick } from "../commands/crew/tick";
import { gitAt } from "../core/git";
import { parseRunFile, newRunFile } from "../crew/run-state";
import { readReservations } from "../crew/machine-participants";
import { dispatchLegacy } from "../runtime/legacy-writer";
import { addTree } from "../trees/acquire";
import { fastCrewDeps } from "./crew-fake-deps";
import { env, OWN, tickPorts } from "./crew-tick-fast";
import { offer, world } from "./crew-tick-fixture";
import type { AsyncRunner, Runner } from "../core/run";

export async function pausedPlacement(repo: { dir: string; root: string }, stage: "git" | "host", isolatedRunner: Runner, isolatedAsyncRunner: AsyncRunner) {
  const root = realpathSync(repo.dir);
  const folder = join(root, ".git/spec-board/crew");
  mkdirSync(folder, { recursive: true });
  const file = join(folder, "run.md");
  writeFileSync(file, newRunFile({ overseer: OWN, runner: "anton", started: "now", caps: { workers: 2, babysitters: 1 } }));
  const resume = Promise.withResolvers<void>();
  const paused = Promise.withResolvers<void>();
  const server = Bun.serve({ hostname: "127.0.0.1", port: 0, async fetch() {
    paused.resolve();
    await resume.promise;
    return new Response("ok");
  } });
  const wait = "await fetch(" + JSON.stringify(server.url.href) + ")";
  if (stage === "git") writeFileSync(join(root, ".git/hooks/post-checkout"),
    '#!/bin/sh\ncase "$PWD" in */one) exec "' + process.execPath + '" -e \x27' + wait + '\x27;; esac\n', { mode: 0o755 });
  const deps = fastCrewDeps(root, { env, gitAnswers: [[["git", "remote", "get-url", "origin"], { code: 2, stderr: "No such remote" }]], asyncRunner: {
    run(argv) {
      if (argv[0] !== "claude" || argv[1] !== "--bg") throw Error("unexpected host call");
      const name = argv[3]!.split(" ")[0];
      const output = "backgrounded · job-" + name + " · " + argv[3];
      return isolatedAsyncRunner.run([process.execPath, "-e",
        (stage === "host" && name === "one" ? wait + ";" : "") + "console.log(" + JSON.stringify(output) + ")"], { timeoutMs: 10000 });
    },
  }, place: async spec => {
    const branch = "feat/" + spec;
    const added = await addTree(gitAt(root, isolatedRunner), { folder: spec, branch }, join(repo.root, "trees"),
      { base: "main", fetchTimeoutMs: 10000, beforeAdd: () => undefined, cwd: root, runner: isolatedAsyncRunner });
    return added.ok ? { ok: true, value: { kind: "found", path: added.value.path, branch } } : added;
  } });
  const { fake } = tickPorts(world(offer("one"), offer("two")), []);
  const read = () => parseRunFile(readFileSync(file, "utf8")).launched.map(r => r.id);
  const durable = Promise.withResolvers<void>();
  const watcher = watch(folder, () => { if (read().includes("job-two")) durable.resolve(); });
  const tick = dispatchLegacy(root, ["crew", "tick"], deps.runner, () =>
    crewTick(root, [], deps, { world: fake.world, agents: fake.agents }), { refusal: "none" });
  try {
    await Promise.race([Promise.all([paused.promise, durable.promise]), tick.then(text => { throw Error(text); })]);
    expect(read()).toEqual(["job-two"]);
    expect(readReservations(join(root, ".git"))?.[1]).toMatchObject({ backgroundId: "job-two" });
  } finally {
    resume.resolve();
    watcher.close();
    await tick;
    server.stop(true);
  }
  expect(await tick).toContain("2 launched");
  expect(read()).toEqual(["job-two", "job-one"]);
}
