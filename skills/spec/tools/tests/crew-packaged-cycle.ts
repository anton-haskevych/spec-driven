import { expect } from "bun:test";
import { existsSync, readFileSync, readdirSync, renameSync } from "node:fs";
import { join } from "node:path";
import { CLAIM_REFS } from "../claims/remote-payload";
import { RECORD_REF } from "../record/layout";
import { sessionDocPath } from "../sessions/session-doc";
import { phaseDocPath } from "../plan/kinds";
import { runtimeSession } from "./runtime-claim-factories";
import { helpers } from "./crew-positive-host";
import type { prepare } from "./crew-packaged-git";

type Project = ReturnType<typeof prepare>;
type Running = ReturnType<Project["controller"]>;

async function until(controller: Running, ready: () => boolean) {
  const end = Date.now() + 180000;
  while (Date.now() < end) {
    if (ready()) return;
    if (controller.child.exitCode !== null) throw Error(JSON.stringify(await controller.result));
    await Bun.sleep(50);
  }
  throw Error("No verified dispatch in time");
}

function command(project: Project, active: Running) {
  const { home, launch, f: { socket: { state } } } = project;
  const input = state.input!;
  const { request, cwd, skill } = JSON.parse(input[0].text.split("\n")[1]!);
  expect(skill).toBe(input[1].path);
  return async (...args: string[]) => {
    const worker = launch(state.workerId, cwd, request, skill, ...args);
    const pid = worker.child.pid;
    const line = [process.execPath, ...worker.args, ...(args.length ? ["--", ...args] : [])]
      .map(word => word.includes(" ") ? '"' + word + '"' : word).join(" ");
    const item = { type: "commandExecution", id: "exec-" + crypto.randomUUID(), source: "unifiedExecStartup",
      command: "/bin/zsh -c 'GIT_ALLOW_PROTOCOL=file exec " + line + "'", cwd, processId: String(pid + 10000),
      startedAtMs: Date.now(), status: "inProgress", exitCode: null, aggregatedOutput: null };
    // The paginated host persists commands only at exit. A restarted controller
    // cannot assume a subscription to an existing thread. Also exercise the
    // original host contract with positive in-progress rows after restart.
    const subscribed = state.workerId === "worker2" || !args.length;
    if (subscribed) project.f.socket.event("item/started", item);
    else state.actions.unshift(item);
    const result = await worker.result;
    const file = join(home, "group-" + pid);
    if (existsSync(file)) renameSync(file, file + ".exited");
    Object.assign(item, { status: result.code === 0 ? "completed" : "failed", exitCode: result.code, aggregatedOutput: result.text });
    if (subscribed) {
      project.f.socket.event("item/completed", item);
      state.actions.unshift(item);
    }
    console.log(state.workerId, args.slice(0, 2).join(" ") || "bootstrap", result.code, result.text.split("\n")[0]);
    const stopped = active.child.exitCode !== null ? await active.result : undefined;
    expect(result.code, JSON.stringify({ args, result, stopped })).toBe(0);
    expect(result.error).toBe("");
    expect(result.text).toMatch(/^Crew command [a-f0-9]{64}\n/);
    return result.text;
  };
}

function reviews(project: Project) {
  const { f } = project;
  const { state, hooks } = f.socket;
  f.snapshot.sessions = [f.self, runtimeSession({ ...f.self.ref, id: state.workerId }, { cwd: state.worker, status: "busy" })];
  const reports = helpers(f, state.workerId + "-");
  const respond = hooks.native!;
  hooks.native = (method, params) => {
    if (method === "initialize") return project.initialize();
    if (method === "thread/start" && state.archived) {
      expect(reports.checked.size).toBe(4);
      Object.assign(state, { worker: "", archived: false, workerId: "worker2", turn: "assigned2",
        input: undefined, name: null, report: "", actions: [] });
      hooks.native = next => next === "initialize" ? project.initialize() : undefined;
      return;
    }
    return respond(method, params);
  };
  return reports;
}

async function edit(project: Project, active: Running, phase: string) {
  const { f } = project;
  const { state } = f.socket;
  const run = command(project, active);
  const copy = f.workers.get("a")!;
  const module = phase === "1" ? "words" : "total";
  const source = module + ".ts";
  const test = module + ".test.ts";
  const patch = (file: string, value: string) => {
    copy.write(file, value);
    state.actions.unshift({ type: "fileChange", id: crypto.randomUUID(), status: "completed" });
  };
  patch(test, 'import { test, expect } from "bun:test"; import { count } from "./' + module + '"; test("count", () => expect(count()).toBe(' + phase + '));');
  patch(source, "export const count = () => 0;");
  expect(await run("worker", "test", "alpha", phase)).toContain("Tests failed");
  patch(source, phase === "1" ? "export const count = () => 1;" : 'import {count as first} from "./words"; export const count = () => first() + 1;');
  expect(await run("worker", "test", "alpha", phase)).toContain("Tests passed");
  const committed = await run("worker", "commit", "alpha", phase, source, test, "0", phase === "1" ? "2" : "nothing");
  const head = copy.git("rev-parse", "HEAD");
  expect(committed).toContain("Committed " + head);
  expect(copy.git("diff", "--name-only", head + "^", head).split("\n").sort()).toEqual([source, test].sort());
  expect(await run("phase", "tick", "alpha", phase, phase + ".1")).toContain("Recorded");
  expect(await run("phase", "note", "alpha", phase, "Completed phase " + phase + ".")).toContain("Note saved");
  const result = await run("handoff", "alpha", phase);
  const remote = (...args: string[]) => f.repo.git("--git-dir", f.repo.origin, ...args);
  for (const branch of ["feat/alpha", "feat/alpha-pr-a"]) expect(remote("rev-parse", branch)).toBe(head);
  const doc = JSON.parse(remote("show", RECORD_REF + ":" + phaseDocPath("alpha", phase)));
  expect(doc.tasks[0].doneBySession.ref.id).toBe(state.workerId);
  expect(doc.handoff.actor.ref.id).toBe(state.workerId);
  expect(result).toContain(head);
  const report = result.slice(result.indexOf("\n") + 1);
  state.report = phase === "1" ? ["**Phase one complete.**", "", "```text", report.trimEnd(), "```"].join("\n") : report;
}

export async function packagedCycle(project: Project) {
  const { f, directory, blocked } = project;
  const { state, frames, calls } = f.socket;
  let active = project.controller();
  const dir = join(f.crew.machine.native.common, "spec-board");
  const archives = [];
  try {
    for (const phase of ["1", "2"]) {
      await until(active, () => frames.length === Number(phase));
      expect(state.input?.[0].text).toContain("GIT_ALLOW_PROTOCOL=file exec " + process.execPath);
      expect(state.input?.[0].text).not.toContain("installed --assets");
      const pack = await command(project, active)();
      expect(pack).toContain("Workflow: reserved-worker");
      expect(pack).toContain("execute alpha " + phase);
      expect(pack).toContain(f.assets.revision);
      expect(pack).toContain("Picked: Phase " + phase);
      checkMaterial(pack, phase);
      if (phase === "1") {
        state.waiting = true;
        const interruption = await active.result;
        expect(interruption.text).toContain("held");
        expect(f.worker()?.state).toBe("owned");
        expect(frames).toHaveLength(1);
        state.waiting = false;
        console.log("restarting controller during verified claim");
        active = project.controller();
      } else expect(pack).toContain("words.ts");
      archives.push(reviews(project));
      await edit(project, active, phase);
    }
    const result = await active.result;
    expect(result.code, JSON.stringify(result)).toBe(0);
    expect(result.text).toContain("crew finished");
    expect(frames).toHaveLength(2);
    expect(f.socket.emptyReads).toEqual(["unnamed", "alpha execute 1", "unnamed", "alpha execute 2"]);
    expect(f.socket.retained.at(-1)).toBeTrue();
    expect(calls.filter(c => c === "thread/archive")).toHaveLength(2);
    expect(calls.filter(c => c === "thread/start")).toHaveLength(2);
    expect(calls).not.toContain("thread/resume");
    expect(archives.map(row => row.checked.size)).toEqual([4, 4]);
    expect(existsSync(f.file)).toBeFalse();
    expect(existsSync(join(directory, "crew-members.json"))).toBeFalse();
    expect(readFileSync(f.run, "utf8")).toContain("state: finished");
    expect(readdirSync(dir).filter(name => name.endsWith(".closed"))).toHaveLength(2);
    expect(f.repo.git("ls-remote", "origin", CLAIM_REFS + "/*")).toBe("");
    const remote = (...args: string[]) => f.repo.git("--git-dir", f.repo.origin, ...args);
    expect(remote("diff", "--name-status", RECORD_REF + "^", RECORD_REF)).toBe("D\t" + sessionDocPath(f.self.ref));
    expect(remote("ls-tree", RECORD_REF, "sessions")).toBe("");
    for (const path of ["words.ts", "words.test.ts", "total.ts", "total.test.ts"])
      expect(remote("show", "feat/alpha:" + path)).toContain("count");
  } finally {
    state.waiting = true;
    await active.result;
    expect(existsSync(blocked)).toBeFalse();
  }
}

function checkMaterial(pack: string, phase: string) {
  expect(pack).toContain(phase + ".1");
  expect(pack).toContain("Complete live tasks — specs/alpha/phases/" + phase + ".json");
  expect(pack).not.toMatch(/Missing effective content|Stop until|Stop execution|Partial —|Parked:|Inspection only/);
  if (phase === "1") expect(pack).not.toContain("Completed phase 1.");
  else expect(pack.split("Completed phase 1.")).toHaveLength(2);
  expect(pack).not.toContain("Read now (not inlined)");
  expect(pack).toContain("Count each input exactly once.");
  expect(pack).toContain("No dependencies beyond Bun.");
  expect(pack).toContain("Use a matching root test module.");
  expect(pack).toContain("bun test passes");
  expect(pack).toContain("Use the assigned worker gate.");
  expect(pack).toContain("Only edit the assigned files.");
  expect(pack.trimEnd()).toEndWith("</spec-pack>");
  for (const body of ["### words.ts\nexport const count = () => 1;", '### words.test.ts\nimport { test, expect } from "bun:test"; import { count } from "./words"; test("count", () => expect(count()).toBe(1));']) {
    if (phase === "1") expect(pack).not.toContain(body);
    else expect(pack).toContain(body);
  }
}
