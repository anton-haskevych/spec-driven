import assert from "node:assert/strict";
import { hostname } from "node:os";
import { managedBoard } from "../../commands/managed-board";
import type { Task } from "../../plan/docs/phase-doc";
import { specDocPath, validateRecordDoc } from "../../plan/kinds";
import { writeRecord } from "../../record/write";
import { pointer } from "../join-fixtures";
import { conversation } from "./join-conversation";
import { folder, joinFiles, progress, spec, type Project } from "./join-project";

export async function approvedImport(p: Project) {
  const { cwd, deps, generation, repo, tip, read } = p;
  const { original } = await joinFiles(p);
  const ended = await managedBoard(cwd, { action: "end", generation }, deps);
  assert(ended.ok);
  repo.git("switch", "-c", "feat/alpha", original);
  const file = folder + pointer("2");
  const checked = read(file).replace("[ ] Review it", "[x] Review it");
  repo.write(file, checked);
  repo.commitAll("Finish a task on the published branch");
  repo.git("push", "-q", "-u", "origin", "feat/alpha");
  const head = repo.git("rev-parse", "HEAD");
  const recordSha = tip();
  const entry = conversation(p, ["join", spec, "--from-tree"]);
  repo.write(file, checked + "unpublished change");
  assert.equal((await entry.execute()).ok, false);
  assert.equal(tip(), recordSha);
  assert.equal(read(file), checked + "unpublished change");
  repo.write(file, checked);
  const fresh = conversation(p, ["join", spec, "--from-tree"]);
  const result = await fresh.execute();
  assert(result.ok && result.value.kind === "recorded" && result.value.registration === "ended", JSON.stringify(result));
  const plan = p.plans().joined(spec);
  const task = plan?.phases[1]?.tasks[0];
  assert(task?.done && task.evidence === head);
  assert.deepEqual(task.doneBySession, { ref: deps.own, host: hostname() });
  assert.equal((await fresh.execute()).ok, false);
  await protectAttribution(p, task);
  assert.deepEqual(p.unexpected, []);
}

async function protectAttribution(p: Project, task: Task) {
  const { repo, tip, read } = p;
  repo.git("switch", "main");
  const entryExport = conversation(p, ["record", "export", spec]);
  assert.match(await entryExport.ask(), /Review it/);
  const exported = await entryExport.reply("Yes, export this snapshot");
  assert(exported.ok && exported.value.kind === "exported", JSON.stringify(exported));
  repo.commitAll("Publish the Markdown copy with its banner");
  repo.git("push", "-q", "origin", "main");
  const board = tip();
  const unjoin = await conversation(p, ["record", "export", spec, "--unjoin"]).preview();
  assert(!unjoin.ok && unjoin.reason.includes("board-only"), JSON.stringify(unjoin));
  assert.equal(tip(), board);
  assert.match(read(progress), /On the board/);
  assert.deepEqual(p.plans().joined(spec)?.phases[1]?.tasks[0], task);
}

export async function staleRegistration(p: Project) {
  await joinFiles(p);
  const path = specDocPath(spec);
  const change = await writeRecord(p.port, view => ({ ops: [
    { op: "update", path, ifVersion: view.version(path), patch: { planVersion: 2 } },
  ] }), { validate: validateRecordDoc });
  assert(change.kind === "landed");
  const before = p.read(progress);
  const result = await conversation(p, ["record", "export", spec]).preview();
  assert(!result.ok, JSON.stringify(result));
  assert.equal(p.tip(), change.tip);
  assert.equal(p.read(progress), before);
  assert.deepEqual(p.unexpected, []);
}
