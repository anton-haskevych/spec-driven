import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { controllerToken, parseRunFile } from "../crew/run-state";
import type { TestRepo } from "./git-repo";
import { claimRaces } from "./crew-claim-release";
import { task } from "./record-factories";
import type { PhaseDoc } from "../plan/docs/phase-doc";
import { expect } from "bun:test";
import { gitAt, gitCommonDir } from "../core/git";
import type { Runner } from "../core/run";
import { readReservations } from "../crew/machine-participants";
import { crewCheck } from "../commands/crew/check";
import { crewId, withSessionHost, type CrewHost } from "../runtime/crew-host";
import { crewDepsOn } from "./crew-fake-deps";
import { agent } from "./crew-tick-fast";

export async function retainedClaim(cwd: string, runner: Runner, worker: string, merged: boolean) {
  const common = gitCommonDir(gitAt(cwd, runner));
  if (!common.ok) throw Error(common.reason);
  const rows = readReservations(common.value);
  const row = rows?.find(r => r.state === "owned" && r.handle.session.id === worker);
  if (row?.state !== "owned") throw Error("missing worker");
  const { reservation: r, session } = row.handle;
  const id = crewId(session);
  const job = { ...agent(id, "done", "alpha execute 1"), sessionId: session.id, cwd: r.cwd };
  const host: CrewHost = {
    own: { id: "controller", source: session.source }, revision: r.revision, sessions: [],
    agents: () => ({ ok: true, value: [job] }), lastTurn: () => "All work finished",
    async launch() { throw Error("read only"); }, async refresh() {}, async confirm() { throw Error("read only"); },
  };
  const deps = crewDepsOn(runner, { env: { CODEX_THREAD_ID: host.own.id },
    machine: { automatic: true, host: r.machine, directory: () => cwd + "/no-machine" } });
  deps.workers.codex = async refs => refs.map(() => ({ runtime: "codex", turn: "finished", shutdown: "verified" }));
  const line = await withSessionHost(host, () => crewCheck(cwd, [id], deps));
  expect(line.includes("not merged back"), line).toBe(!merged);
  expect(readReservations(common.value)).toEqual(rows);
  return merged ? claimRaces(row, runner) : undefined;
}

export function checkProgress(text: string) {
  expect(JSON.parse(text).tasks).toMatchObject([{ done: true }, { done: true }, { done: true },
    { done: true, doneBySession: { ref: { source: { runtime: "codex" } } } }]);
}

export function priorProgress(phase: PhaseDoc, base: string) {
  const previous = [2, 3, 4].map(i => task({ id: "1." + i, text: "Prior task " + i, done: true, evidence: base }));
  phase.tasks.unshift(...previous);
}

export function incidentHistory() {
  const earlier = { type: "agentMessage", id: "earlier", phase: "final_answer", text: "Publication is held" };
  const steering = { type: "userMessage", content: [{ type: "text", text: "Adjust the caller" }] };
  return [...Array.from({ length: 34 }, (_, i) => ({ type: "reasoning", id: "work" + i })), earlier,
    ...Array.from({ length: 258 }, (_, i) => ({ ...(i < 4 ? steering : { type: "reasoning" }), id: "step" + i }))];
}

// The folder of a finished worker is gone. Its branch can still hold work that never reached origin.
export async function closesWithoutFolder(repo: TestRepo, root: string, lane: string, head: string,
  invoke: (dir: string, id: string, request: string, args: string[]) => Promise<string>) {
  const dir = join(root, ".git/spec-board/crew");
  const run = () => readFileSync(join(dir, "run-alpha.md"), "utf8");
  const file = join(dir, "reservations.json");
  const crew = (...args: string[]) => invoke(root, "controller", "oversee-crew alpha", ["crew", ...args]);
  const job = "codex-second";
  const action = (name: string, ...args: string[]) => crew(name, "--spec", "alpha", "--controller", controllerToken(run()), ...args);
  expect(await crew("check", job)).toContain("Its work landed. The next tick closes it");
  await action("pause");
  repo.git("worktree", "remove", lane);
  const branch = "refs/heads/feat/alpha-pr-a";
  repo.git("update-ref", branch, repo.git("commit-tree", head + "^{tree}", "-p", head, "-m", "never pushed"));
  expect(await crew("check", job)).toContain("Its work is not merged back");
  expect(existsSync(file)).toBeTrue();
  repo.git("update-ref", branch, head);
  expect(await action("tick", "--no-launch")).toContain("1 closed out · 0 launched");
  expect(await action("tick", "--no-launch")).toContain("0 closed out · 0 launched");
  expect(existsSync(file)).toBeFalse();
  expect(parseRunFile(run())).toMatchObject({ state: "stood-down", launched: [] });
  expect(run().match(/stopped codex-second/g)).toHaveLength(1);
  await action("resume");
}
