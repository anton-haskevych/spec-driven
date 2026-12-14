import { expect } from "bun:test";
import { existsSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import type { Runner } from "../core/run";
import type { runAuthorReviewCycle } from "../runtime/codex/author-review-cycle";
import { personaBindings } from "../runtime/codex/personas";
import { pendingPickup, pickupFile } from "../runtime/codex/pickup-state";
import { reviewCases } from "./author-review-cycle-cases";
import { cycleHost } from "./author-review-cycle-host";
import type { TestRepo, WorkingCopy } from "./git-repo";
import { completePlan } from "./planning-complete";
import { brief, dir, own, quote, research } from "./planning-fixture";
import type { LiveStep } from "./planning-live";
import { capture, livePackage } from "./planning-live-cases";
import { seedReviewRoles } from "./review-override";

export async function reviewLive(repo: TestRepo, pilot: WorkingCopy, runner: Runner) {
  const { home, root, cwd, socketPath, installer, plugin, catalog, invoke, serve } = livePackage(repo, pilot);
  const f = cycleHost(repo, pilot, runner, root);
  let receiver: string | undefined;
  const sessions = serve(socketPath, join(home, ".codex"), async (method, params) => {
    if (method === "thread/start") receiver = /review-live\.ts --receiver ([\w-]+)/.exec(String(params.developerInstructions))?.[1];
    const result = await f.request(method, params);
    if (result.ok) return result.value;
  });
  const refs = () => repo.git("--git-dir", repo.origin, "show-ref");
  const before = refs();
  const original = repo.git("rev-parse", "HEAD");
  const file = pickupFile(cwd, runner);
  const reviewer = f.reviewer.env.CODEX_THREAD_ID;
  async function planning(step: LiveStep) {
    const result = await invoke(step);
    expect(result.code, result.error).toBe(0);
    return result.out;
  }
  async function run(input: object, thread: string, options: Parameters<typeof invoke>[1] = {}) {
    const { out, error, code } = await invoke(input, {
      script: "review-live", env: { CODEX_THREAD_ID: thread }, ...options,
    });
    expect(out, error).not.toBeEmpty();
    const result: Awaited<ReturnType<typeof runAuthorReviewCycle>> = JSON.parse(out);
    expect(code, error).toBe(result.kind === "blocked" ? 1 : 0);
    return result;
  }
  const handoff = { action: "handoff" };
  const review = { action: "review", slots: [4] };
  try {
    for (const bad of [{ ...handoff, approved: true }, { action: "ask" }]) {
      expect((await run(bad, own)).kind).toBe("blocked");
    }
    for (const options of [{ pin: "sha256:" + "0".repeat(64) }, { endpoint: socketPath }, { env: { CODEX_HOME: installer } }])
      expect((await run(handoff, own, options)).kind).toBe("blocked");
    expect(sessions.methods.size + catalog.methods.size).toBe(0);

    seedReviewRoles(pilot);
    pilot.commitAll("Project override");
    for (const copy of [repo, pilot]) copy.git("remote", "remove", "origin");
    f.select("idea");
    await planning(capture);
    f.select("prep");
    const prompt = await planning({ action: "prep", brief });
    expect(prompt).toContain(quote);
    f.approve(prompt, "research");
    await planning({ action: "research" });
    research(pilot);
    pilot.commitAll("Record both research lenses");
    const base = pilot.git("rev-parse", "HEAD");
    const proposal = await planning(completePlan("propose"));
    const create = completePlan("create");
    for (const { path, text } of create.files) expect(proposal).toContain("## " + dir + "/" + path + "\n\n" + text);
    expect((await invoke(create)).code).toBe(1);
    f.approve(proposal, "create");
    const changed = create.files.map(file => file.path === "technical.md" ? { ...file, text: file.text + "\n" } : file);
    expect((await invoke({ action: "create", files: changed })).code).toBe(1);
    expect(pilot.git("rev-parse", "HEAD")).toBe(base);
    expect(pilot.git("status", "--porcelain")).toBe("");
    await planning(create);
    expect(pilot.git("diff", "--name-only", base, "HEAD").split("\n")).toEqual(create.files.map(f => dir + "/" + f.path).sort());
    const question = await planning({ action: "ask" });
    expect((await run(handoff, own)).kind).toBe("blocked");
    expect(f.starts).toEqual([]);
    f.approve(question, "invite-review");
    expect(await run(handoff, own)).toMatchObject({ kind: "pending", message: expect.stringContaining(reviewer) });
    if (!receiver) throw Error("Missing receiver instructions");
    const reserved = pendingPickup(file);
    expect(reserved).toMatchObject({ successor: reviewer, outgoing: own, reviewTurn: "orientation", root });
    expect(await run(review, reviewer, { receiver })).toMatchObject({ kind: "blocked", reason: expect.stringContaining("[author-turns]") });
    f.finishAuthor();
    expect((await run(review, reviewer, { original: cwd })).kind).toBe("blocked");
    const reads = f.sessionCalls.length;
    for (const bad of [{ ...review, author: own },
      { ...review, slots: "4" }, { ...review, assignments: {} }, { ...review, prompts: [] },
      { ...review, attempted: { council_1: "reported" } }, { ...review, council: { questions: [], reports: [] } },
      { ...review, synthesis: { questions: [], answers: [] } }]) {
      expect((await run(bad, reviewer)).kind).toBe("blocked");
    }
    expect(f.sessionCalls).toHaveLength(reads);
    const invitation = f.turns.get(own)!.at(-1)!.items[0]!;
    const approved = invitation.content;
    invitation.content = [{ type: "text", text: "Looks good" }];
    expect(await run(review, reviewer, { receiver })).toMatchObject({ kind: "blocked", reason: expect.stringContaining("[approvals]") });
    invitation.content = approved;
    expect(pendingPickup(file)).toEqual(reserved);
    const thread = f.threads[reviewer]!.thread;
    const active = thread.status;
    thread.status = { type: "idle" };
    expect((await run(review, reviewer)).kind).toBe("blocked");
    expect(pendingPickup(file)).toEqual(reserved);
    thread.status = active;
    await completeLocalReview(pilot, { ...f, plugin }, home, root, receiver, run);
    expect(f.starts).toEqual(["thread/start", "turn/start"]);
    expect(personaBindings(f.common.legacyProjectDir, root, true)).toMatchObject({
      ok: true, value: expect.stringContaining(join(root, "agents/prior-art-reviewer.md")),
    });
    expect(sessions.methods).toEqual(new Set(["thread/loaded/list", "thread/read", "thread/turns/list", "thread/items/list", "thread/start", "turn/start"]));
    expect(catalog.methods).toEqual(new Set(["plugin/installed", "skills/list"]));
    expect(existsSync(join(cwd, ".git/spec-board"))).toBeFalse();
    expect(refs()).toBe(before);
    expect(repo.git("rev-parse", "HEAD")).toBe(original);
    for (const copy of [repo, pilot]) expect(copy.git("status", "--porcelain")).toBe("");
    return { root, revision: f.common.revision, version: plugin.localVersion };
  } finally {
    sessions.stop();
    catalog.stop();
  }
}

export async function completeLocalReview(
  pilot: WorkingCopy, f: ReturnType<typeof cycleHost>, home: string, root: string, receiver: string,
  run: (input: object, thread: string, options: { receiver: string; env?: Record<string, string> }) => ReturnType<typeof runAuthorReviewCycle>,
  beforeCommit?: (input: object) => Promise<void>, clear = false,
) {
  const { cwd, runner } = f.host;
  const reviewer = f.reviewer.env.CODEX_THREAD_ID;
  const file = pickupFile(cwd, runner);
  const plugin = f.plugin;
  async function receive(step: object, thread = reviewer) {
    const result = await run(step, thread, { receiver });
    if (result.kind !== "delegate") return result;
    for (const task of result.tasks) {
      const command = task.message.split("\n")[2]!;
      const argv = command.split(" ");
      const child = "child-" + task.task_name;
      expect(argv.slice(0, 3)).toEqual([process.execPath, join(root, "skills/spec/tools/runtime/codex/review-assignment.ts"), task.task_name]);
      expect(argv).toHaveLength(4);
      expect(argv[3]).toMatch(/^[a-f0-9]{64}$/);
      function execute(id: string, args = argv) {
        const proc = Bun.spawnSync(args, { cwd, timeout: 5000, env: {
          HOME: home, PATH: process.env.PATH, CODEX_THREAD_ID: id, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1",
        } });
        return { code: proc.exitCode, out: proc.stdout.toString(), error: proc.stderr.toString() };
      }
      if (!f.executions.size) {
        for (const id of [reviewer, own, ""]) expect(execute(id)).toMatchObject({ code: 1, out: "" });
        expect(execute(child, [...argv, "extra"])).toMatchObject({ code: 1, out: "" });
        expect(execute(child, [...argv.slice(0, 3), "0".repeat(64)])).toMatchObject({ code: 1, out: "" });
        expect(execute(child, [...argv.slice(0, 2), "council_4", argv[3]!])).toMatchObject({ code: 1, out: "" });
        const pending = pendingPickup(file)!;
        for (const change of [{ head: "0".repeat(40) }, { revision: "stale" }, { successor: "substitute" }, { root: cwd }]) {
          const stale = Buffer.from(JSON.stringify({ pickup: { ...pending, ...change } })).toString("base64url");
          expect(execute(child, [...argv.slice(0, 3), stale])).toMatchObject({ code: 1, out: "" });
        }
        pilot.write("dirty-fixture", "Uncommitted work");
        expect(execute(child)).toMatchObject({ code: 1, out: "" });
        unlinkSync(join(cwd, "dirty-fixture"));
        expect(execute(child, [...argv.slice(0, 3), argv[3] + "x"])).toMatchObject({ code: 1, out: "" });
      }
      const { code, out, error } = execute(child);
      expect(code, error).toBe(0);
      expect(error).toBe("");
      expect(JSON.parse(out.split("\n")[0]!)).toMatchObject({ child, seat: task.task_name, pickup: { cwd, root, successor: reviewer } });
      f.executions.set(task.task_name, { command, aggregatedOutput: out });
      task.message = out.slice(out.indexOf("\n") + 1);
    }
    return result;
  }
  await reviewCases(pilot, { ...f, plugin }, {
    clear, reviewer: ({ spec, ...step }) => receive(step),
    author: ({ spec, ...step }) => receive(step, own),
    async afterThree({ spec, ...step }) {
      const child = f.threads["child-council_2"]!.thread;
      const parent = child.parentThreadId;
      child.parentThreadId = own;
      expect(await receive(step)).toMatchObject({ kind: "blocked", reason: expect.stringContaining("[discovery]") });
      child.parentThreadId = parent;
      plugin.enabled = false;
      expect(await receive(step)).toMatchObject({ kind: "blocked", reason: expect.stringContaining("[author-catalog/plugin/installed]") });
      plugin.enabled = true;
      const env = { CODEX_THREAD_ID: reviewer, CLAUDE_CODE_SESSION_ID: "private-conflict" };
      const conflict = await run(step, reviewer, { receiver, env });
      expect(conflict).toMatchObject({ kind: "blocked", reason: expect.stringContaining("[reviewer-identity]") });
      expect(JSON.stringify(conflict)).not.toContain("private-conflict");
    },
    beforeCommit: beforeCommit && (({ spec, ...step }) => beforeCommit(step)),
  });
}
