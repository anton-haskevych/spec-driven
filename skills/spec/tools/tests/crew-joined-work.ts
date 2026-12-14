import { expect } from "bun:test";
import { existsSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { runCodexCommand } from "../codex";
import type { WorkerHandle } from "../crew/worker-ownership";
import { phaseDocPath } from "../plan/kinds";
import { RECORD_REF } from "../record/layout";
import { sessionDocPath } from "../sessions/session-doc";
import { restart, type Fixture } from "./crew-joined-refill-git";
import { unwrap } from "./crew-tick-fixture";
import type { WorkingCopy } from "./git-repo";
import { routeGh, stubRunner } from "./stub-runner";

export async function releaseWorker(copy: WorkingCopy, handle: WorkerHandle, f: Fixture, lane = false) {
  const { session, reservation: { cwd, repository, machine, target: { spec, id } } } = handle;
  const { crew, assets, generation, installations } = f;
  const branch = copy.git("branch", "--show-current");
  const gh = stubRunner([[["gh", "pr", "view", lane ? "feat/alpha" : branch], { code: 1, stderr: "no pull requests found" }]]);
  const runner = routeGh(gh, f.runner);
  const commands = new Map([["Test phase changes", [process.execPath, "test", "./src"]]]);
  const work = { ...crew, worker: crew.writer ? { generation, installations, runner, commands } : { runner, commands } };
  const invoke = (...command: string[]) => runCodexCommand([
    "--request", "execute " + spec + " " + id, "--skill", join(assets.root, "skills/spec/SKILL.md"),
    "--revision", assets.revision, "--legacy-project", cwd, "--", ...command,
  ], cwd, { runner, assets, env: { CODEX_THREAD_ID: session.id }, crew: work,
    now: () => new Date().toISOString(), observe: async () => { throw Error("unexpected pilot"); } });
  const actor = { ref: session, host: machine };
  const phase = () => JSON.parse(copy.git("--git-dir", f.repo.origin, "show", RECORD_REF + ":" + phaseDocPath(spec, id)));
  expect(phase().tasks[0].done).toBeFalse();
  expect((await invoke("claim", "take", spec, "other")).ok).toBeFalse();
  f.socket.state.changed = true;
  expect((await invoke("claim", "take", spec, id)).ok).toBeFalse();
  f.socket.state.changed = false;
  expect(unwrap(await invoke("claim", "take", spec, id))).toContain("Claim taken");
  const path = join(repository, "spec-board", "claims", spec + "#" + id + ".json");
  expect(existsSync(path)).toBeTrue();
  if (lane) expect(unwrap<string>(await restart(f))).toContain("working " + handle.turn);
  copy.write("src/work-" + id + ".ts", "export const phase = " + JSON.stringify(id) + ";\n");
  copy.write("src/work-" + id + ".test.ts", `import { expect, test } from "bun:test";
import { phase } from "./work-${id}";
test("phase ${id}", () => expect(phase).toBe("${id}"));
`);
  const footer = "Crew: needs you 0 (in-flight.md) · say if wrong 0 · PR group ready no · next nothing · servers stopped none";
  copy.commitAll("[handoff] " + spec + ": completed phase " + id + "\n\n" + footer);
  const head = copy.git("rev-parse", "HEAD");
  const task = id + ".1";
  if (!crew.writer && id === "1") {
    const refs = copy.git("ls-remote", "origin");
    f.repo.write(".git/spec-board/interactive/unobserved", "pending");
    expect((await invoke("phase", "tick", spec, id, task)).ok).toBeFalse();
    expect(copy.git("ls-remote", "origin")).toBe(refs);
    expect(phase().tasks[0].done).toBeFalse();
    expect(existsSync(path)).toBeTrue();
    unlinkSync(join(repository, "spec-board/interactive/unobserved"));
  }
  expect(unwrap(await invoke("phase", "tick", spec, id, task))).toContain(task);
  expect(phase().tasks).toMatchObject([{ id: task, done: true, doneBySession: actor, evidence: head + " on origin/" + branch }]);
  expect(copy.git("--git-dir", f.repo.origin, "rev-parse", "refs/heads/" + branch)).toBe(head);
  const note = "Review completed phase " + id + ".\n";
  expect(unwrap(await invoke("phase", "note", spec, id, note))).toContain("saved");
  expect(phase().handoff).toMatchObject({ note, actor });
  if (lane) expect(unwrap(await f.invoke())).toContain("working " + handle.turn);
  const before = copy.git("--git-dir", f.repo.origin, "rev-parse", RECORD_REF);
  if (lane) {
    const command = commands.get("Test phase changes")!;
    commands.clear();
    expect((await invoke("handoff", spec, id)).ok).toBeFalse();
    expect(existsSync(path)).toBeTrue();
    commands.set("Test phase changes", command);
  }
  const result = await invoke("handoff", spec, id);
  expect(result.ok, JSON.stringify({ result, gh: gh.calls, id, refs: copy.git("ls-remote", "origin") })).toBeTrue();
  const report = unwrap(result);
  if (lane) expect(gh.calls).toBeEmpty();
  expect(report).toContain(head + "\n" + footer);
  expect(existsSync(path)).toBeFalse();
  const child = copy.git("--git-dir", f.repo.origin, "rev-parse", RECORD_REF);
  expect(copy.git("show", "-s", "--format=%P", child)).toBe(before);
  expect(copy.git("diff", "--name-status", before, child)).toBe("D\t" + sessionDocPath(session));
  return { head, report };
}
