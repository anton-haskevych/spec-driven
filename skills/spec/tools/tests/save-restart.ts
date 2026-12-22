import { expect } from "bun:test";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { admitBackground } from "../crew/background-admission";
import { runFileStore } from "../crew/deps";
import { newRunFile } from "../crew/run-state";
import { RECORD_REF } from "../record/layout";
import { dispatchLegacy } from "../runtime/legacy-writer";
import { nativeThread } from "./codex-fixture";
import { fastCrewDeps } from "./crew-fake-deps";
import { env, OWN } from "./crew-tick-fast";
import type { TestRepo } from "./git-repo";
import { installedPath } from "./installed-commands";
import { own } from "./planning-fixture";
import { livePackage, serve } from "./planning-package";

async function verifyAdmission(cwd: string, home: string) {
  const deps = fastCrewDeps(cwd, { env, machine: { automatic: true, host: "mac", directory: () => join(home, "machine") } });
  const result = runFileStore(cwd, deps.runner);
  if (!result.ok) throw Error(result.reason);
  const store = result.value;
  const text = newRunFile({ runner: "anton", started: "then", overseer: OWN, caps: { workers: 1, babysitters: 1 } });
  store.write(text);
  await dispatchLegacy(cwd, ["crew", "tick"], deps.runner, async () => {
    const admission = await admitBackground(store, deps, text, { kind: "execute", spec: "other", id: "1" });
    expect(admission).toMatchObject({ ok: true });
    return "reserved";
  }, { refusal: "none" });
}

export async function interruptedSave(repo: TestRepo) {
  repo.git("switch", "main");
  repo.write("docs/specs/a/progress.md", "saved");
  repo.commitAll("plan");
  const source = repo.git("rev-parse", "HEAD");
  const board = repo.git("rev-parse", "HEAD^");
  repo.git("--git-dir", repo.origin, "update-ref", RECORD_REF, board);
  repo.write("unrelated.txt", "keep");
  repo.git("add", "unrelated.txt");
  const index = repo.git("ls-files", "--stage");
  const { cwd, root, home, revision, runScript, catalog, socketPath } = livePackage(repo, repo);
  const daemon = serve(socketPath, join(home, ".codex"), (method, params) => {
    if (method === "thread/loaded/list") return { data: [own], nextCursor: null };
    if (method === "thread/read" && params.threadId === own)
      return { thread: { ...nativeThread(own, cwd).thread, status: { type: "active", activeFlags: [] } } };
  });
  const path = installedPath(home);
  const cli = join(root, "skills/spec/tools/codex.ts");
  const script = join(root, "skills/spec/tools/tests/save-interrupt.ts");
  const save = (interrupt = "") => runScript("--preload", [script, cli, "spec", "create a", revision, "--", "publish-docs", "a"],
    {}, { GIT_ALLOW_PROTOCOL: "file", PATH: path, INTERRUPT_SAVE: interrupt });
  const hook = join(home, "hook-count");
  writeFileSync(join(cwd, ".git/hooks/pre-push"), '#!/bin/sh\necho hook >>"' + hook + '"\n', { mode: 0o755 });
  try {
    const active = save("yes");
    const deadline = Date.now() + 6000;
    while (!existsSync(join(home, "ready")) && Date.now() < deadline) await Bun.sleep(10);
    let competing;
    try { competing = await save(); }
    finally { writeFileSync(join(home, "continue"), ""); }
    const stopped = await active;
    expect(stopped.code, stopped.out + stopped.error).toBe(86);
    expect(competing.out).toContain("publication in progress");
    expect(repo.git("--git-dir", repo.origin, "rev-parse", "main")).toBe(source);
    // Someone else's command in the same process group is no sign that the stopped one left anything running.
    const neighbour = Bun.spawn(["sleep", "30"]);
    let recovered;
    try { recovered = await save(); }
    finally { neighbour.kill(); }
    expect(recovered.out, recovered.error).toContain("Verified " + source.slice(0, 7));
    expect((await save()).out).toContain("already on origin");
    expect(readFileSync(join(home, "pushes"), "utf8")).toBe(source + ":refs/heads/main\n");
    expect(readFileSync(hook, "utf8")).toBe("hook\n");
    expect(repo.git("--git-dir", repo.origin, "rev-parse", RECORD_REF)).toBe(board);
    expect(repo.git("ls-files", "--stage")).toBe(index);
    await verifyAdmission(cwd, home);
  } finally {
    daemon.stop();
    catalog.stop();
  }
}
