import { expect } from "bun:test";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Runner } from "../core/run";
import { SETTINGS_FILE } from "../playbook/settings";
import { RECORD_REF } from "../record/layout";
import { nativeThread } from "./codex-fixture";
import type { TestRepo, WorkingCopy } from "./git-repo";
import { completePlan } from "./planning-complete";
import { dir, own, research, slug, stub } from "./planning-fixture";
import { completeLocalReview } from "./review-live-cases";
import { seedReviewRoles } from "./review-override";
import { setupRoute, type Route } from "./review-route-fixture";

function recordTransport(home: string) {
  const bin = Bun.which("git");
  if (!bin) throw Error("Missing fixture Git");
  const log = join(home, "attempts");
  writeFileSync(join(home, "git"), `#!/bin/sh
if [ "$1" = push ]; then
  echo "$8" >> ${Bun.$.escape(log)}
  [ "$LOSS" = before ] && exit 96
  ${Bun.$.escape(bin)} "$@" || exit 98
  [ "$LOSS" = after ] && exit 97
  exit 0
fi
exec ${Bun.$.escape(bin)} "$@"
`, { mode: 0o755 });
  return () => readFileSync(log, "utf8").trim().split("\n");
}

async function publishPlan({ f, run }: Route, revise: boolean) {
  f.select("prep");
  f.answerAuthor(await run({ action: "prep" }), "Looks good!");
  await run({ action: "research" });
  const draft = completePlan("propose");
  if (revise) {
    const first = completePlan("propose");
    first.files.find(file => file.path === "design.md")!.text += "\nApply the percentage after the fixed discount.\n";
    f.answerAuthor(await run(first), "Change the flow to use the original subtotal.");
    await run({ ...first, action: "create" }, 1);
  }
  f.answerAuthor(await run(draft), "The flow looks good.");
  await run({ ...draft, action: "create" });
  const question = await run({ action: "publish-plan", stage: "question" });
  expect(question).toContain("on main");
  expect(question).toContain("agreed corrections");
  expect(question).not.toMatch(/Approve|reply exactly|[a-f0-9]{16}/);
  f.answerAuthor(question, "Publish and review!");
  await run({ action: "review", stage: "handoff" }, 1);
  expect(f.starts).toBeEmpty();
  await run({ action: "publish-plan", stage: "deliver" });
  expect(f.turns.get(own)).toHaveLength(revise ? 5 : 4);
  await run({ action: "publish-plan", stage: "deliver" }, 1);
  expect(f.starts).toBeEmpty();
}

async function review(route: Route, pilot: WorkingCopy, published: string, clear: boolean) {
  const { f, run, home, root, plugin, invoke } = route;
  await run({ action: "review", stage: "question" }, 1);
  expect(pilot.git("ls-remote", "origin", "refs/heads/main")).toContain(published);
  route.reply.mode = "success";
  await run({ action: "review", stage: "handoff" });
  f.finishAuthor();
  if (!route.token) throw Error("Missing receiver");
  await completeLocalReview(pilot, { ...f, plugin }, home, root, route.token, async (step, id, options) => {
    const result = await invoke(step, { script: "planning-request", receiver: options.receiver,
      env: { CODEX_THREAD_ID: id, ...options.env } });
    const outcome = JSON.parse(result.out);
    expect(result.code, result.error).toBe(outcome.kind === "blocked" ? 1 : 0);
    return outcome;
  }, undefined, clear);
  expect(f.turns.get(route.reviewer)).toHaveLength(clear ? 1 : 2);
  expect(f.executions.size).toBe(9);
}

const publication = (stage: string) => ({ action: "publish-review", stage });
const reader = "reader";

function finish(route: Route) {
  const { f, reviewer, cwd, root } = route;
  f.turns.get(reviewer)!.at(-1)!.status = "completed";
  f.threads[reviewer]!.thread.status = { type: "idle" };
  const fresh = nativeThread(reader, cwd);
  const active = { type: "active", activeFlags: [] };
  fresh.thread.status = active;
  f.threads[reader] = fresh;
  f.turns.set(reader, [{ id: "read", status: "inProgress", items: [{ type: "userMessage", id: "select", content: [
    { type: "text", text: "review " + slug }, { type: "skill", name: "spec", path: join(root, "skills/spec/SKILL.md") },
  ] }] }]);
}

async function rejectExpired({ f, reviewer, run }: Route) {
  const history = f.turns.get(reviewer)!;
  const approved = history.at(-1)!;
  const send = () => run(publication("deliver"), 1, { CODEX_THREAD_ID: reviewer });
  approved.status = "completed";
  history.push({ ...approved, id: "later", status: "inProgress" });
  await send();
  history.pop();
  approved.status = "inProgress";
  const report = f.turns.get("child-integration_architect")![0]!.items.at(-1)!;
  const prior = report.text;
  report.text = "Changed verdict";
  await send();
  report.text = prior;
}

async function delivery(route: Route, repo: TestRepo, pilot: WorkingCopy, loss: string) {
  const { run, f, reviewer } = route;
  const env = { CODEX_THREAD_ID: reviewer };
  const remote = (...args: string[]) => repo.git("--git-dir", repo.origin, ...args);
  const plan = remote("rev-parse", "main");
  const sha = pilot.git("rev-parse", "HEAD");
  const count = f.turns.get(reviewer)!.length;
  const send = publication("deliver");
  await run(send, 1);
  await run(publication("question"), 1, env);
  if (loss === "after") await rejectExpired(route);
  const origin = pilot.git("remote", "get-url", "origin");
  pilot.git("remote", "set-url", "origin", repo.dir);
  try { await run(send, 1, env); }
  finally { pilot.git("remote", "set-url", "origin", origin); }
  remote("update-ref", RECORD_REF, plan);
  await run(send, 1, env);
  remote("update-ref", "-d", RECORD_REF);
  await run(send, loss === "none" ? 0 : 1, { ...env, LOSS: loss });
  await run(send, 1, env);
  const tip = remote("rev-parse", "main");
  expect(tip === plan).toBe(loss === "before");
  remote("update-ref", "refs/heads/main", plan, tip);
  await run(send, 1, env);
  expect(f.turns.get(reviewer)).toHaveLength(count);
  remote("update-ref", "refs/heads/main", tip, plan);
  finish(route);
  if (loss === "after") {
    const tree = remote("rev-parse", tip + "^{tree}");
    const copy = remote("commit-tree", tree, "-p", plan, "-p", tip + "^2", "-m", "Same contents");
    remote("update-ref", "refs/heads/main", copy, tip);
    await run(publication("reconcile"), 1, { CODEX_THREAD_ID: reader });
    remote("update-ref", "refs/heads/main", tip, copy);
  }
  await verifyRead(route, loss, tip);
  expect(pilot.git("rev-parse", "HEAD")).toBe(sha);
  if (loss === "before") return;
  expect(remote("rev-parse", "main^", "main^2^")).toBe(plan + "\n" + plan);
  expect(remote("diff", "--raw", "--no-abbrev", plan, tip)).toEqual(pilot.git("diff", "--raw", "--no-abbrev", sha + "^", sha));
}

async function verifyRead({ f, run, reviewer, cwd }: Route, loss: string, tip: string) {
  const read = (code = 1) => run(publication("reconcile"), code, { CODEX_THREAD_ID: reader });
  await run(publication("deliver"), 1, { CODEX_THREAD_ID: reader });
  if (loss === "before") { await read(); return; }
  const turns = f.turns.get(reviewer)!;
  for (const item of [turns.at(-1)!.items[0]!, turns[0]!.items[0]!, f.turns.get(own)!.at(-1)!.items[0]!]) {
    const prior = item.content;
    item.content = [{ type: "text", text: "Different decision" }];
    await read();
    item.content = prior;
  }
  const report = f.turns.get("child-council_1")![0]!.items.at(-1)!;
  const prior = report.text;
  report.text = "Different report";
  await read();
  report.text = prior;
  const result = await read(0);
  expect(JSON.parse(result)).toMatchObject({ publishedAt: tip, artifact: {
    text: readFileSync(join(cwd, dir, "reviews/2026-12-12-discount-base.md"), "utf8"),
  } });
  expect(await read(0)).toBe(result);
}

function scenario(loss: string) {
  return async (repo: TestRepo, pilot: WorkingCopy, runner: Runner) => {
    repo.write(SETTINGS_FILE, "---\ndocs: main\n---\n");
    stub(repo);
    research(repo);
    seedReviewRoles({ ...repo, dir: pilot.dir });
    repo.commitAll("Shared prep and roles");
    repo.git("push", "-q", "origin", "main");
    pilot.git("pull", "--ff-only", "origin", "main");
    const route = setupRoute(repo, pilot, runner);
    try {
      const attempts = recordTransport(route.home);
      await publishPlan(route, loss === "before");
      const plan = repo.git("--git-dir", repo.origin, "rev-parse", "main");
      await review(route, pilot, plan, loss === "none");
      expect(attempts()).toEqual([plan + ":refs/heads/main"]);
      await delivery(route, repo, pilot, loss);
      expect(route.starts).toHaveLength(2);
      expect(attempts()).toHaveLength(2);
    } finally { route.sessions.stop(); route.catalog.stop(); }
  };
}

export const sharedReviewCases = ["after", "before", "none"].map(loss =>
  ["shared review once, transport loss " + loss, scenario(loss), 480000] as const);
