import { expect } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Runner } from "../core/run";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import type { PrivatePrepPorts } from "../launch/private-prep";
import { inspectCandidate } from "../runtime/codex/candidate";
import { runInteractiveController } from "../runtime/codex/interactive-controller-run";
import type { RuntimeSession } from "../runtime/sessions";
import type { TestRepo, WorkingCopy } from "./git-repo";
import { interactivePortFixture } from "./interactive-port-fixture";
import { completePlan } from "./planning-complete";
import { brief, dir, own, quote, research, slug } from "./planning-fixture";
import { planningSession } from "./planning-live-cases";
import { asyncStubRunner } from "./stub-runner";

const parent = "docs/specs/checkout";
const waiting = parent + "/phases/phase-1.md";
const inherited = dir + "/research/2026-12-11-wave-0-discounts.md";
const relation = "related:\n  - checkout: Wait for discounts.\n";
const seed = dir + "/seed.md";
const args = ["launch", "prep", slug];

function publishFixture(repo: TestRepo, pilot: WorkingCopy) {
  repo.write(parent + "/CLAUDE.md", "---\nstatus: active\nowner: spec-tests\n---\n# Checkout\n");
  repo.write(parent + "/progress.md", "- [ ] Phase 1 — Checkout → `phases/phase-1.md`\n");
  repo.write(waiting, "---\nneeds: [" + slug + "]\n---\n## Deliverables\n- [ ] Show the total\n");
  repo.write(dir + "/CLAUDE.md", "---\nstatus: prep\npriority: p1\n" + relation + "---\n# Cart totals\n");
  repo.write(seed, "---\nfrom: checkout\nfrom-session: owner\n---\n# Cart totals\n> " + quote + "\n");
  repo.write(inherited, "---\nlens: inherited\nwave: 0\nfrom: checkout\n---\nDiscounts in src/cart.ts:1\n");
  repo.commitAll("Seed cart totals");
  const origin = join(repo.root, "seed.git");
  repo.git("clone", "-q", "--bare", repo.dir, origin);
  for (const copy of [repo, pilot]) copy.git("remote", "set-url", "origin", origin);
  pilot.git("fetch", "-q", repo.dir, "main");
  pilot.git("merge", "--ff-only", "FETCH_HEAD");
}

function session(id: string, cwd: string, status: RuntimeSession["status"]): RuntimeSession {
  return { ref: { source: LOCAL_CODEX, id }, cwd, status, observedAt: "now", changedAt: "now", changedFrom: "updatedAt" };
}

function fixture(author: ReturnType<typeof planningSession>, runner: Runner) {
  const { original, cwd, root, socketPath: endpoint } = author.pkg;
  const candidate = inspectCandidate(root);
  if (!candidate.ok) throw Error(candidate.reason);
  const f = interactivePortFixture(cwd);
  const thread = { ...f.thread, id: own, name: slug + " prep" };
  f.replies.set("thread/start", { cwd, thread });
  f.replies.set("thread/read", { thread });
  const daemon = { socketPath: endpoint, status: "running", cliVersion: "0.177.1", appServerVersion: "0.177.3" };
  f.native.runner = asyncStubRunner([[["codex", "app-server", "daemon", "version"], { stdout: JSON.stringify(daemon) }]]);
  const caller = session("owner", original, "busy");
  const sessions = [caller];
  const capture = { request: args.join(" "), binding: "parent-turn", parent: "checkout", question: "", answer: "" };
  const ports: PrivatePrepPorts = {
    kind: "prep", original, cwd, runner, endpoint, own: caller.ref,
    native: { ...f.native, connect: async path => {
      expect(path).toBe(endpoint);
      return f.native.connect(f.endpoint);
    } },
    installation: { source: LOCAL_CODEX, candidate: candidate.value }, capture: () => capture,
    async snapshot() { return { sessions, coverage: [{ source: LOCAL_CODEX, state: "complete" }] }; },
  };
  const request = (...argv: string[]) => runInteractiveController(argv, undefined, undefined, ports);
  const sent = (method: string) => f.calls.filter(c => c.method === method);
  return { ...f, request, capture, sessions, thread, sent, ports };
}

type Fixture = ReturnType<typeof fixture>;
async function approve(f: Fixture, argv = args) {
  const question = await f.request(...argv);
  if (!question.ok || question.value.kind !== "question") throw Error(JSON.stringify(question));
  const text = question.value.finalAnswer;
  for (const part of [quote, "Discounts in src/cart.ts:1", waiting, 'needs ["cart-totals"]']) expect(text).toContain(part);
  f.capture.question = text;
  f.capture.answer = text.match(/Approve prep [a-f0-9]{16}/)?.[0] ?? "";
  expect(f.capture.answer).not.toBeEmpty();
}

function record(f: Fixture, author: ReturnType<typeof planningSession>) {
  f.replies.set("turn/start", { threadId: own, turn: { id: "turn-0", status: "inProgress" } });
  f.events.after = method => {
    if (method === "thread/name/set") f.sessions.push(session(own, author.pkg.cwd, "idle"));
    if (method !== "turn/start") return;
    const { input, threadId } = f.calls.at(-1)!.params;
    expect(threadId).toBe(own);
    expect(input).toEqual([{ type: "text", text: "prep " + slug }, { type: "skill", name: "spec", path: author.pkg.skill.path }]);
    author.turns.push({ id: "turn-0", status: "inProgress", items: [{ id: "first", type: "userMessage", content: input }] });
    f.sessions[1]!.status = "busy";
    f.replies.set("thread/read", { thread: { ...f.thread, status: { type: "active", activeFlags: [] }, turns: author.turns } });
    f.replies.set("thread/turns/list", { data: author.turns, nextCursor: null });
  };
}

async function create(author: ReturnType<typeof planningSession>, pilot: WorkingCopy) {
  const { setActor, head, invoke, pending, answer } = author;
  const before = head();
  const prep = { action: "prep", brief } as const;
  setActor("different");
  expect((await invoke(prep)).code).toBe(1);
  expect(head()).toBe(before);
  setActor(own);
  const question = await pending(prep);
  for (const part of [quote, inherited, waiting]) expect(question).toContain(part);
  answer(question, "research");
  await pending({ action: "research" });
  research(pilot);
  pilot.commitAll("Add required research");
  const files = completePlan("propose").files.map(file => file.path === "CLAUDE.md"
    ? { ...file, text: file.text.replace("status: draft\n", "status: draft\n" + relation) } : file);
  answer(await pending({ action: "propose", files }), "create");
  const base = head();
  setActor("different");
  expect((await invoke({ action: "create", files })).code).toBe(1);
  expect(head()).toBe(base);
  setActor(own);
  expect(await pending({ action: "create", files })).toContain("Created locally");
  expect(pilot.git("rev-parse", "HEAD^")).toBe(base);
  expect(pilot.git("diff", "--name-only", before, "HEAD", "--", seed, inherited, waiting)).toBe("");
}

async function launched(repo: TestRepo, pilot: WorkingCopy, runner: Runner) {
  publishFixture(repo, pilot);
  const author = planningSession(repo, pilot);
  try {
    const f = fixture(author, runner);
    const before = author.head();
    await approve(f);
    record(f, author);
    f.events.lose = "turn/start";
    expect(await f.request("reply", ...args)).toMatchObject({ status: "pending" });
    f.events.lose = "";
    expect((await f.request("reply", ...args)).ok).toBeFalse();
    const first = author.turns[0]!.items[0]!;
    const exact = first.content;
    first.content = [{ type: "text", text: "prep different" }];
    expect(await f.request("reconcile", ...args)).toMatchObject({ status: "pending" });
    first.content = exact;
    for (let i = 0; i < 2; i++)
      expect(await f.request("reconcile", ...args)).toMatchObject({ ok: true, value: { kind: "delivered", threadId: own } });
    await create(author, pilot);
    expect(repo.git("rev-parse", "HEAD")).toBe(before);
    expect(repo.git("--git-dir", join(repo.root, "seed.git"), "rev-parse", "HEAD")).toBe(before);
    expect(f.sent("thread/start")).toHaveLength(1);
    expect(f.sent("turn/start")).toHaveLength(1);
  } finally { author.sessions.stop(); author.pkg.catalog.stop(); author.restoreTests(); }
}

async function refusals(repo: TestRepo, pilot: WorkingCopy, runner: Runner) {
  publishFixture(repo, pilot);
  const author = planningSession(repo, pilot);
  try {
    const f = fixture(author, runner);
    const { capture, ports, request } = f;
    for (const bad of [[...args, "--host", "claude"], [...args, "1"], ["launch", "create", slug],
      [...args, "--host", "codex", "--host", "codex"], ["launch", "prep", "other"]])
      expect(await request(...bad)).toMatchObject({ status: "blocked" });
    capture.parent = "wrong";
    expect((await request(...args)).ok).toBeFalse();
    capture.parent = "checkout";
    ports.own.id = "other";
    expect((await request(...args)).ok).toBeFalse();
    ports.own.id = "owner";
    const wrongOwner: Runner = { run(argv, options) {
      return argv.includes("GIT_AUTHOR_IDENT") ? { code: 0, stdout: "other <other@test> 0 +0000", stderr: "" }
        : runner.run(argv, options);
    } };
    expect((await fixture(author, wrongOwner).request(...args)).ok).toBeFalse();
    await approve(f);
    const answer = capture.answer;
    capture.answer += " later";
    expect((await request("reply", ...args)).ok).toBeFalse();
    capture.answer = answer;
    capture.binding = "different-turn";
    expect((await request("reply", ...args)).ok).toBeFalse();
    capture.binding = "parent-turn";
    f.sessions.push(session("another", ports.cwd, "idle"));
    expect((await request("reply", ...args)).ok).toBeFalse();
    f.sessions.pop();
    for (const [copy, path] of [[repo, waiting], [pilot, inherited], [repo, seed]] as const) {
      const original = readFileSync(join(copy.dir, path), "utf8");
      copy.write(path, original + "Changed\n");
      expect((await request("reply", ...args)).ok).toBeFalse();
      copy.write(path, original);
    }
    const snapshot = ports.snapshot;
    ports.snapshot = async () => ({ sessions: f.sessions, coverage: [] });
    expect((await request("reply", ...args)).ok).toBeFalse();
    ports.snapshot = snapshot;
    expect(f.events.connections).toBe(0);
    expect(f.sent("thread/start")).toHaveLength(0);
  } finally { author.sessions.stop(); author.pkg.catalog.stop(); author.restoreTests(); }
}

function interrupted(event: "thread/start" | "occupied" | "prior turn" | "wrong acknowledgement" | "success") {
  return async (repo: TestRepo, pilot: WorkingCopy, runner: Runner) => {
    publishFixture(repo, pilot);
    const author = planningSession(repo, pilot);
    try {
      const f = fixture(author, runner);
      const explicit = [...args, "--host", "codex"];
      f.capture.request = explicit.join(" ");
      await approve(f, explicit);
      record(f, author);
      const recorded = f.events.after;
      if (event === "thread/start") f.events.lose = event;
      if (event === "wrong acknowledgement") f.replies.set("turn/start", { turn: { id: "wrong", status: "inProgress" } });
      if (event === "prior turn") f.replies.set("thread/read", { thread: { ...f.thread, turns: [{ id: "earlier" }] } });
      f.events.after = method => {
        recorded(method);
        if (method === "thread/read" && event === "occupied")
          f.sessions.push(session("competitor", author.pkg.cwd, "busy"));
      };
      const replies = await Promise.all([f.request("reply", ...explicit), f.request("reply", ...explicit)]);
      expect(replies.filter(result => result.ok)).toHaveLength(event === "success" ? 1 : 0);
      expect(replies.some(result => !result.ok && result.status === "pending")).toBeTrue();
      expect((await f.request("reply", ...explicit)).ok).toBeFalse();
      if (event !== "success") expect(await f.request("reconcile", ...explicit)).toMatchObject({ status: "pending" });
      expect(f.sent("thread/start")).toHaveLength(1);
      expect(f.sent("turn/start")).toHaveLength(event === "success" || event === "wrong acknowledgement" ? 1 : 0);
      expect(f.events.closed).toBe(f.events.connections);
    } finally { author.sessions.stop(); author.pkg.catalog.stop(); author.restoreTests(); }
  };
}

export const spinOffLaunchCases = [
  ["spin-off launch rejects substituted requests, owners, hosts and changed material", refusals, 90000],
  ...(["thread/start", "occupied", "prior turn", "wrong acknowledgement", "success"] as const).map(event =>
    ["spin-off launch concurrent delivery with " + event, interrupted(event), 90000] as const),
  ["spin-off launch recovers the original turn through packaged prep and creation", launched, 180000],
] as const;
