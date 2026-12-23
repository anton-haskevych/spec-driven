import { workersOf } from "../crew/read-workers";
import { valueOf } from "./hub-fixture";
import { expect } from "bun:test";
import { appendFileSync, existsSync, readFileSync, writeFileSync, realpathSync } from "node:fs";
import { dirname, join } from "node:path";
import type { TestRepo, WorkingCopy } from "./git-repo";
import type { packagedFixture } from "./packaged-entry-fixture";
import { RECORD_REF } from "../record/layout";
import { withSettings } from "./tree";

export async function supportCards(repo: WorkingCopy, reader: TestRepo,
  { root, revision, cli, fixtureDaemon }: Pick<ReturnType<typeof packagedFixture>, "root" | "revision" | "cli" | "fixtureDaemon">) {
  const home = dirname(root);
  const agent = (id: string, state = "active") => fixtureDaemon(id, home, state).env;
  let env = agent("01ab1234-1234-7123-a123-123456789abc");
  const run = (target: string, ...args: string[]) => cli(["spec-support", target, revision, "--", ...args], {
    ...env, HOME: home, GIT_ALLOW_PROTOCOL: "file", GIT_AUTHOR_NAME: "support", GIT_AUTHOR_EMAIL: "support@example.org",
    GIT_COMMITTER_NAME: "support", GIT_COMMITTER_EMAIL: "support@example.org",
  });
  const board = (...args: string[]) => reader.git("--git-dir", reader.origin, ...args);
  const title = "Worker cannot finish handoff";
  const note = "Bug · Release should finish. The worker is stuck. See private case oak.";
  const add = ["card", "add", title, "--app", "codex", "--quote", "I cannot hand off", "--commitment", "asked",
    "--note", note, "--priority", "p0", "--tag", "Overseers", "--tag", "Reliability", "--ref", "support:oak"];
  withSettings(repo);
  repo.write("skills/spec-support/SKILL.md", readFileSync(join(root, "skills/spec-support/SKILL.md"), "utf8"));
  repo.commitAll("Project board");
  repo.git("push", "origin", "main");
  const before = board("show-ref");
  expect((await run(title, ...add)).code).toBe(1);
  expect(board("show-ref")).toBe(before);
  repo.write(".claude-plugin/plugin.json", readFileSync(join(root, ".claude-plugin/plugin.json"), "utf8"));
  repo.commitAll("Support project");
  repo.git("push", "origin", "main");
  const reviewed = board("show-ref");
  const preview = await run("board", "card", "list", "--all", "--json");
  expect(JSON.parse(preview.stdout).cards).toEqual([]);
  expect(board("show-ref")).toBe(reviewed);
  const added = await run(title, ...add);
  expect(added.stdout, added.stderr).toContain("c1 added");
  const tip = board("rev-parse", RECORD_REF);
  env = agent("01ab1234-1234-7123-a123-123456789abd", "systemError");
  expect((await run("c1", "card", "update", "c1", "--priority", "p2")).code).toBe(1);
  env = agent("01ab1234-1234-7123-a123-123456789abe");
  expect((await run(title, ...add)).stdout).toContain("already has card c1");
  for (const args of [["card", "tag", "c2", "Scheduling"], ["card", "update", "c2", "--priority", "p1"],
    ["card", "tag", "c1", "--remove", "Reliability"], ["card", "drop", "c1", "discard"], ["crew", "start"], ["push"]])
    expect((await run("c1", ...args)).code).toBe(1);
  expect(board("rev-parse", RECORD_REF)).toBe(tip);
  expect((await run("Scheduling", "card", "tag", "Scheduling", "--kind", "area", "--summary", "Worker capacity")).stdout).toContain("Scheduling");
  expect((await run("c1", "card", "tag", "c1", "Scheduling")).stdout).toContain("Scheduling");
  expect((await run("c1", "card", "update", "c1", "--status", "doing")).stdout).toContain("updated");
  const rows = await run("board", "card", "list", "--all", "--json");
  expect(JSON.parse(rows.stdout)).toMatchObject({ live: true, pending: 0,
    tags: [{ name: "Scheduling", kind: "area", summary: "Worker capacity" }],
    cards: [{ card: { title, note, status: "doing", priority: "p0",
      tags: ["Overseers", "Reliability", "Scheduling"] }, origin: { app: "codex", quote: "I cannot hand off", ref: "support:oak" } }] });
  const latest = board("rev-parse", RECORD_REF);
  const old = board("rev-parse", tip + ":cards/0/c1.json");
  expect((await run("c1", "card", "update", "c1", "--note", "stale", "--if-version", old)).stdout).toContain("refused");
  expect(board("rev-parse", RECORD_REF)).toBe(latest);
  await run("c1", "card", "close", "c1", "Reporter verified the same handoff");
  expect(JSON.parse(board("show", RECORD_REF + ":cards/0/c1.json"))).toMatchObject({ status: "done",
    closed: { why: "Reporter verified the same handoff" } });
  expect((await run("board", "card", "check")).stdout).toContain("card check: clean");
}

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
  const rows = () => valueOf(workersOf(realpathSync.native(join(repo.dir, ".git"))));
  const held = rows();
  expect(held).toMatchObject([{ session: "codex-" + writer.env.CODEX_THREAD_ID, spec: "checkout", target: "2", cwd: worker, state: "started", slot: 1 }]);
  expect(await execute("claim", "take", "checkout", "2")).toContain("already yours");
  expect(rows()).toEqual(held);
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
  expect(rows()).toMatchObject([{ state: "released" }]);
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
