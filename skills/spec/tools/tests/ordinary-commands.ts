import { expect } from "bun:test";
import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { WorkingCopy } from "./git-repo";
import type { packagedFixture } from "./packaged-entry-fixture";

export async function ordinaryCommands(repo: WorkingCopy, reader: WorkingCopy, f: ReturnType<typeof packagedFixture>) {
  const { cli, root, revision } = f;
  const own = "01ab1234-1234-7123-a123-123456789abc";
  const home = dirname(root);
  const { bin, env, methods } = f.fixtureDaemon(own, home, "active");
  const identity = { HOME: home, GIT_AUTHOR_NAME: "tester", GIT_AUTHOR_EMAIL: "test@example.com",
    GIT_COMMITTER_NAME: "tester", GIT_COMMITTER_EMAIL: "test@example.com", GIT_ALLOW_PROTOCOL: "file" };
  let actor = env;
  let cwd = repo.dir;
  const block = join(bin, "unexpected-claude");
  writeFileSync(join(bin, "claude"), '#!/bin/sh\ntouch "' + block + '"\nexit 99\n', { mode: 0o755 });
  const before = repo.git("status", "--porcelain");
  let pin = "";
  const invoke = (name: string, text: string, ...args: string[]) => cli([
    name, text, ...(args.length ? [pin, "--", ...args] : []),
  ], { ...identity, ...actor }, cwd);
  async function call(name: string, text: string, ...tail: string[]) {
    const result = await invoke(name, text, ...tail);
    expect(result.code, result.stdout + result.stderr).toBe(0);
    return result.stdout;
  }

  const first = await call("spec-resume", "checkout");
  expect(first).toContain('mode="resume"');
  expect(first).toContain("Next chunk: Phase 2");
  expect(first).not.toContain("Picked: Phase");
  expect(await call("spec", "resume checkout")).toContain("Next chunk: Phase 2");
  expect(await call("spec-status", "checkout")).toContain("1 of 2 done");
  expect(await call("spec-list", "")).toContain("checkout");
  expect(methods).toEqual([]);
  expect(repo.git("status", "--porcelain")).toBe(before);
  const start = await invoke("spec-execute", "checkout");
  expect(start.code, start.stdout).toBe(0);
  expect(start.stdout).toContain("Picked: Phase 2");
  const selectedPackage = JSON.parse(start.stderr);
  expect(selectedPackage).toEqual({ root, revision, version: f.version });
  pin = selectedPackage.revision;
  expect((await invoke("spec-resume", "checkout", "claim", "take", "checkout", "2")).code).toBe(1);
  expect((await invoke("spec-resume", "checkout", "context", "execute", "checkout", "2")).code).toBe(1);
  expect(existsSync(join(repo.dir, ".git/spec-board/claims"))).toBeFalse();

  expect(await call("spec", "execute checkout 2")).toContain("Picked: Phase 2");
  const selected = await call("spec-execute", "phase 2");
  expect(selected).toContain('spec="checkout"');
  expect(selected).toContain("Picked: Phase 2");
  expect(await call("spec", "execute phase 6")).toContain("no Phase 6 in checkout");
  for (const mode of ["update", "handoff", "review", "babysit"]) {
    const result = await call("spec-" + mode, mode === "babysit" ? "checkout default hold" : "checkout");
    expect(result).toContain("mode=\"" + mode + "\"");
    if (mode === "review") expect(result).toContain("principal-engineer");
  }
  expect((await invoke("spec-update", "checkout", "phase", "tick", "another", "2", "2.1")).code).toBe(1);
  expect((await invoke("spec-babysit", "checkout default hold", "pr", "merge", "12")).code).toBe(1);
  expect((await invoke("spec-execute", "checkout 2", "launch", "review", "checkout")).code).toBe(1);
  expect(repo.git("status", "--porcelain")).toBe(before);
  const dir = "docs/specs/checkout";
  repo.write("docs/specs/_playbook/settings.md", "---\ndocs: main\nboard:\n  record: off\n---\n");
  appendFileSync(join(repo.dir, dir, "phases/phase-2.md"), "- [ ] total the receipts\n");
  repo.write(dir + "/phases/phase-3.md", "## Deliverables\n- [ ] Send receipts\n");
  appendFileSync(join(repo.dir, dir, "progress.md"), "- [ ] Phase 3 — Send → `phases/phase-3.md`\n");
  repo.write(dir + "/in-flight/phase-2.md", "Start the model.");
  expect(await call("spec-execute", "phase 3")).toContain("Picked: Phase 3");
  repo.commitAll("Original plan");
  repo.git("push", "origin", "HEAD:main");
  const execute = (...args: string[]) => call("spec-execute", "checkout 2", ...args);
  expect(await call("spec-execute", "next")).toContain("board ready");
  const placement = await execute("trees", "place", "checkout", "2");
  const worker = /^Tree: (.+?) ·/m.exec(placement)?.[1];
  if (!worker || !worker.startsWith(home + "/")) throw Error(placement);
  const writer = f.fixtureDaemon("01ab1234-1234-7123-a123-123456789def", home, "active", worker);
  cwd = worker;
  actor = writer.env;
  expect(await execute("claim", "take", "checkout", "2")).toContain("claim: took");
  const file = join(repo.dir, ".git/spec-board/crew/reservations.json");
  const held = readFileSync(file, "utf8");
  expect(JSON.parse(held).workers).toMatchObject([{ session: { id: writer.env.CODEX_THREAD_ID }, reservation: {
    target: { spec: "checkout", id: "2" }, cwd: worker,
  } }]);
  expect(await execute("claim", "take", "checkout", "2")).toContain("already yours");
  expect(readFileSync(file, "utf8")).toBe(held);
  expect(await call("spec-execute", "2")).toContain("Picked: Phase 2");
  expect(await call("spec-update", "checkout")).toContain("Next chunk: Phase 2");
  expect((await invoke("spec-execute", "checkout 2", "question", "ask", "checkout", "3", "Ship?")).code).toBe(1);
  expect(repo.git("-C", worker, "status", "--porcelain")).toBe("");
  expect(await execute("question", "ask", "checkout", "2", "Round totals?")).toContain("Round totals?");
  expect(await execute("question", "answer", "checkout", "2", "No")).toContain("answered Phase 2");
  const note = join(bin, "note.md");
  writeFileSync(note, "Check receipt totals next.");
  expect(await call("spec-update", "checkout", "phase", "tick", "checkout", "2", "#1")).toContain("ticked");
  await call("spec-handoff", "checkout", "phase", "note", "checkout", "2", "--file", note);
  cwd = repo.dir;
  actor = env;
  const interrupted = await call("spec-resume", "checkout");
  expect(interrupted).toContain("Pending local work in " + worker);
  expect(interrupted).toContain(dir + "/in-flight/phase-2.md");
  expect(interrupted).not.toContain("Next chunk: Phase 2");
  cwd = worker;
  actor = writer.env;
  repo.git("-C", worker, "add", dir);
  repo.git("-C", worker, "commit", "-m", "Handoff");
  expect(await call("spec-handoff", "checkout", "publish-docs", "checkout")).toContain("published");
  expect(await call("spec-handoff", "checkout 2", "claim", "release", "checkout")).toContain("claim: released");
  expect(existsSync(file)).toBeFalse();
  cwd = reader.dir;
  actor = env;
  reader.git("pull", "--ff-only", "origin", "main");
  const resumed = await call("spec-resume", "checkout");
  expect(resumed).toContain("Check receipt totals next.");
  expect(resumed).not.toContain("Start the model.");
  const next = resumed.split("### Next chunk: Phase 2")[1]?.split("###")[0];
  expect(next).toContain("Round totals?");
  expect(next).toContain("total the receipts");
  expect(next).not.toContain("Checkout.java");
  expect(existsSync(block)).toBeFalse();
}
