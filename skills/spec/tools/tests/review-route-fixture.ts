import { expect } from "bun:test";
import { renameSync } from "node:fs";
import { join } from "node:path";
import type { Runner } from "../core/run";
import { pickupFile } from "../runtime/codex/pickup-state";
import { cycleHost } from "./author-review-cycle-host";
import type { TestRepo, WorkingCopy } from "./git-repo";
import { completePlan } from "./planning-complete";
import { brief, own, research, slug } from "./planning-fixture";
import { capture } from "./planning-live-cases";
import { DISCONNECT, livePackage } from "./planning-package";
import { seedReviewRoles } from "./review-override";

export function setupRoute(repo: TestRepo, pilot: WorkingCopy, runner: Runner) {
  const { home, root, cwd, socketPath, catalog, invoke, serve, plugin } = livePackage(repo, pilot);
  renameSync(join(root, "skills/spec/tools/tests"), join(home, "excluded-tests"));
  const f = cycleHost(repo, pilot, runner, root);
  const reviewer = f.reviewer.env.CODEX_THREAD_ID;
  const file = pickupFile(cwd, runner);
  const calls: { method: string; params: Record<string, unknown> }[] = [];
  const reply = { hideReviewer: false, mode: "lost" as "lost" | "success" | "wrong thread" | "wrong turn" | "prior" };
  const starts: Record<string, unknown>[] = [];
  let token: string | undefined;
  let command: string | undefined;
  let interrupt: ((method: string, id: unknown) => void) | undefined;
  const sessions = serve(socketPath, join(home, ".codex"), async (method, params) => {
    calls.push({ method, params });
    if (method.endsWith("/start")) starts.push(params);
    interrupt?.(method, params.threadId);
    if (method === "thread/start") {
      expect(Object.keys(params).sort()).toEqual(["cwd", "developerInstructions"]);
      command = String(params.developerInstructions).split("\n").find(line => line.includes(" --receiver "));
      token = command?.split(" --receiver ")[1];
    }
    if (reply.hideReviewer && method === "thread/loaded/list") return { data: [own], nextCursor: null };
    const result = await f.request(method, params);
    if (method === "turn/start") {
      if (reply.mode === "lost") return DISCONNECT;
      if (reply.mode === "wrong thread") return { threadId: own, turn: { id: "orientation", status: "inProgress" } };
      if (reply.mode === "wrong turn") return { turn: { id: "different", status: "inProgress" } };
    }
    if (method === "thread/read" && params.threadId === reviewer && params.includeTurns && reply.mode === "prior"
      && calls.filter(c => c.method === method && c.params.threadId === reviewer && c.params.includeTurns).length === 2)
      return { thread: { ...f.threads[reviewer]!.thread, name: slug + " review", ephemeral: false, turns: [{ id: "earlier" }] } };
    if (result.ok) return result.value;
  });
  const run = async (input: object, expected = 0, env: Record<string, string> = {}, receiver?: string) => {
    const result = await invoke(input, { script: "planning-request", env, receiver });
    expect(result.code, result.error + result.out).toBe(expected);
    return result.out;
  };
  return { calls, reply, starts, home, root, cwd, socketPath, catalog, sessions, plugin, invoke, f, reviewer, file, run,
    get command() { return command; }, get token() { return token; },
    get interrupt() { return interrupt; }, set interrupt(value) { interrupt = value; } };
}

export type Route = ReturnType<typeof setupRoute>;

export async function createPlan({ f, run }: Route, repo: TestRepo, pilot: WorkingCopy) {
  for (const copy of [repo, pilot]) copy.git("remote", "remove", "origin");
  seedReviewRoles(pilot);
  pilot.commitAll("Project review roles");
  f.select("idea");
  await run(capture);
  f.select("prep");
  f.approve(await run({ action: "prep", brief }), "research");
  await run({ action: "research" });
  research(pilot);
  pilot.commitAll("record both lenses");
  const draft = completePlan("propose");
  for (const file of draft.files) if (file.path === "CLAUDE.md") file.text = file.text.replace("status: draft", "status: draft\nowner: fixture");
  f.approve(await run(draft), "create");
  expect(await run({ ...draft, action: "create" })).toContain('"stage":"question"');
  return pilot.git("rev-parse", "HEAD");
}
