import { expect } from "bun:test";
import { existsSync, readFileSync, readdirSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Runner } from "../core/run";
import type { runAuthorReviewCycle } from "../runtime/codex/author-review-cycle";
import { brief } from "../runtime/codex/pickup-native";
import { pendingPickup } from "../runtime/codex/pickup-state";
import { encodeReceiver, receiverArgs } from "../runtime/codex/planning-review-receiver";
import { createPlan, setupRoute, type Route } from "./review-route-fixture";
import type { TestRepo, WorkingCopy } from "./git-repo";
import { dir as specDir, own, slug } from "./planning-fixture";
import { completeLocalReview } from "./review-live-cases";
import { checkLostFinish, rejectChangedReport, rejectOutOfOrder } from "./review-recovery-cases";

async function invite(route: Route, pilot: WorkingCopy, head: string) {
  const { f, run, cwd, file, reviewer, root } = route;
  const question = { action: "review", stage: "question" };
  const handoff = { action: "review", stage: "handoff", host: "codex" };
  const reconcile = { action: "review", stage: "reconcile" };
  await run(question, 1, { GIT_AUTHOR_NAME: "someone else" });
  await run({ ...question, host: "claude" }, 1);
  const invitation = await run(question);
  expect(invitation).toContain("independent local review");
  expect(invitation).not.toContain(head);
  await run(handoff, 1);
  f.approve(invitation, "invite-review");
  expect(await run({ action: "review", stage: "confirm" })).toContain("not launched");
  await run(reconcile, 1);
  await run({ ...handoff, approved: true }, 1);
  pilot.write("local-work", "preserve");
  await run(handoff, 1);
  unlinkSync(join(cwd, "local-work"));
  expect(f.starts).toBeEmpty();
  await run(handoff, 1);
  const { token, command } = route;
  if (!token) throw Error("Missing installed receiver command");
  expect(command).toBe([Bun.$.escape(process.execPath), Bun.$.escape(join(root, "skills/spec/tools/runtime/codex/planning-request.ts")),
    "--receiver", token].join(" "));
  expect(f.starts).toEqual(["thread/start", "turn/start"]);
  expect(pendingPickup(file)).toMatchObject({ outgoing: own, successor: reviewer, cwd, head, root });
  expect(route.starts).toHaveLength(2);
  const launch = route.calls.slice(0, route.calls.findIndex(c => c.method === "turn/start"));
  expect(launch).toContainEqual({ method: "thread/name/set", params: { threadId: reviewer, name: slug + " review" } });
  expect(launch.filter(c => c.method === "thread/read" && c.params.threadId === reviewer && c.params.includeTurns).length).toBeGreaterThanOrEqual(2);
  expect(route.starts[1]).toEqual({ threadId: reviewer, input: [
    { type: "text", text: brief(pendingPickup(file)!) },
    { type: "skill", name: "spec", path: join(root, "skills/spec/SKILL.md") },
  ] });
  expect(pendingPickup(file)?.reviewTurn).toBeUndefined();
  await run(handoff, 1);
  return token;
}

async function reconcileLaunch(route: Route, token: string) {
  const { f, reviewer, file, run, socketPath } = route;
  const reconcile = { action: "review", stage: "reconcile" };
  const history = f.turns.get(reviewer)!;
  const item = history[0]!.items[0]!;
  const original = item.content;
  item.content = [{ type: "text", text: brief(pendingPickup(file)!) }, { type: "skill", name: "spec", path: "/wrong" }];
  await run(reconcile, 1);
  item.content = original;
  history.push({ id: "later", status: "inProgress", items: [] });
  await run(reconcile, 1);
  history.pop();
  route.reply.hideReviewer = true;
  await run(reconcile, 1);
  route.reply.hideReviewer = false;
  expect(pendingPickup(file)?.reviewTurn).toBeUndefined();
  expect(await run(reconcile)).toContain("Existing local review");
  const reserved = pendingPickup(file);
  expect(reserved?.reviewTurn).toBe("orientation");
  history[0]!.id = "other";
  await run(reconcile, 1);
  history[0]!.id = "orientation";
  expect(pendingPickup(file)).toEqual(reserved);
  const review = { action: "review", slots: [3] };
  const env = { CODEX_THREAD_ID: reviewer };
  await run(review, 1, env, token);
  f.finishAuthor();
  await run(review, 1, { CODEX_THREAD_ID: own }, token);
  await run(review, 1, env, token + "extra");
  const swapped = receiverArgs(token)!;
  swapped[1] = socketPath;
  const reads = f.sessionCalls.length;
  await run(review, 1, env, encodeReceiver(swapped));
  expect(f.sessionCalls.length).toBe(reads);
  await run({ ...review, assignments: {} }, 1, env, token);
}

async function checkRouteReplacement(routeState: Route, pilot: WorkingCopy, receiver: string, input: object) {
  const { cwd, file, home, invoke, reviewer } = routeState;
  const env = { CODEX_THREAD_ID: reviewer };
  const dir = join(cwd, ".git");
  const routes = readdirSync(dir).filter(name => name.startsWith("spec-driven-pickup.json.review-"));
  expect(routes).toHaveLength(1);
  const route = join(dir, routes[0]!);
  const held = join(home, "withheld");
  const prior = () => ({
    refs: pilot.git("show-ref"), head: pilot.git("rev-parse", "HEAD"),
    index: pilot.git("ls-files", "--stage"), status: pilot.git("status", "--porcelain", "--untracked-files=all"),
    reservation: readFileSync(file, "utf8"), documents: readdirSync(join(cwd, specDir), { recursive: true }).sort(),
  });
  const snapshot = prior();
  for (const replacement of [undefined, "0".repeat(64), readFileSync(route, "utf8")]) {
    routeState.interrupt = (method, id) => {
      if (method !== "thread/items/list" || id !== "child-prior_art_reviewer" || !existsSync(file + ".writer")) return;
      routeState.interrupt = undefined;
      renameSync(route, held);
      if (replacement) writeFileSync(route, replacement, { flag: "wx" });
    };
    try {
      const result = await invoke(input, { script: "planning-request", receiver, env });
      expect(routeState.interrupt).toBeUndefined();
      const rejected = JSON.parse(result.out);
      expect(rejected.kind).toBe("blocked");
      expect(rejected.reports).toHaveLength(9);
      expect(result.code).toBe(1);
      expect(prior()).toEqual(snapshot);
      expect(existsSync(route) ? readFileSync(route, "utf8") : undefined).toBe(replacement);
      expect(existsSync(file + ".writer")).toBeFalse();
    } finally {
      if (existsSync(held)) renameSync(held, route);
    }
  }
}

async function exercisePanel(route: Route, pilot: WorkingCopy, receiver: string, head: string) {
  const { f, file, home, root, plugin, invoke, reviewer } = route;
  const env = { CODEX_THREAD_ID: reviewer };
  const checked = new Set<number>();
  let loseFinish = false;
  let recovered: string | undefined;
  const receive: Parameters<typeof completeLocalReview>[5] = async (input, thread, options) => {
    const refuse = async () => {
      const blocked = await invoke(input, { script: "planning-request", receiver, env });
      expect(JSON.parse(blocked.out)).toMatchObject({ kind: "blocked", ok: false });
      expect(blocked.out).not.toContain("Different advice under the same id and turn.");
      expect(blocked.code).toBe(1);
    };
    const count = f.executions.size;
    if (!checked.has(count) && "council" in input) {
      if (count === 4) await rejectChangedReport(f, "council_1", refuse);
      if (count === 6) await rejectOutOfOrder(f, refuse);
      const complete = count === 9 && f.turns.has("child-prior_art_reviewer");
      if (complete) await rejectChangedReport(f, "integration_architect", refuse);
      if (count === 4 || count === 6 || complete) checked.add(count);
      expect(pilot.git("rev-parse", "HEAD")).toBe(head);
    }
    if (loseFinish) {
      loseFinish = false;
      const report = f.turns.get("child-council_1")![0]!.items.at(-1)!;
      const original = report.text;
      route.interrupt = (method, id) => {
        if (method !== "thread/read" || id !== own || !existsSync(file + ".writer")
          || pilot.git("rev-parse", "HEAD") === head) return;
        route.interrupt = undefined;
        report.text = "Changed after commit";
      };
      try { await refuse(); expect(route.interrupt).toBeUndefined(); }
      finally { report.text = original; }
      recovered = await checkLostFinish(pilot, file, f, refuse);
    }
    const result = await invoke(input, { script: "planning-request", receiver: options.receiver,
      env: { CODEX_THREAD_ID: thread, ...options.env } });
    expect(result.out, result.error).not.toBeEmpty();
    const outcome: Awaited<ReturnType<typeof runAuthorReviewCycle>> = JSON.parse(result.out);
    expect(result.code, result.error).toBe(outcome.kind === "blocked" ? 1 : 0);
    return outcome;
  };
  await completeLocalReview(pilot, { ...f, plugin }, home, root, receiver, receive, async input => {
    await checkRouteReplacement(route, pilot, receiver, input);
    loseFinish = true;
  });
  expect([...checked]).toEqual([4, 6, 9]);
  expect(recovered).toBe(pilot.git("rev-parse", "HEAD"));
}

export async function installedReviewRoute(repo: TestRepo, pilot: WorkingCopy, runner: Runner) {
  const route = setupRoute(repo, pilot, runner);
  const { f, root, file, cwd, sessions, catalog } = route;
  const refs = () => repo.git("--git-dir", repo.origin, "show-ref");
  const before = refs();
  const original = repo.git("rev-parse", "HEAD");
  try {
    const head = await createPlan(route, repo, pilot);
    const token = await invite(route, pilot, head);
    await reconcileLaunch(route, token);
    await exercisePanel(route, pilot, token, head);
    expect(route.starts).toHaveLength(2);
    expect(f.executions.size).toBe(9);
    expect(new Set([...f.executions.values()].map(e => e.command)).size).toBe(9);
    expect(existsSync(join(root, "skills/spec/tools/tests"))).toBeFalse();
    expect(pendingPickup(file)).toBeUndefined();
    expect(f.starts).toEqual(["thread/start", "turn/start"]);
    expect(refs()).toBe(before);
    expect(repo.git("rev-parse", "HEAD")).toBe(original);
    expect(pilot.git("rev-parse", "HEAD^")).toBe(head);
    expect(pilot.git("status", "--porcelain")).toBe("");
    expect(existsSync(join(cwd, ".git/spec-board"))).toBeFalse();
  } finally {
    sessions.stop();
    catalog.stop();
  }
}
