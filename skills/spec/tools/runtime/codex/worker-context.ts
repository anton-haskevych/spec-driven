import { lstatSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";
import { committedDocuments } from "../../commands/managed-pickup";
import { resolveSpec } from "../../core/spec-folders";
import { GATES_FILE } from "../../playbook/gates";
import { rootGuidance } from "../../commands/worker-check";
import { workerBase } from "./joined-worker-lane";
import { workerHold } from "./worker-live";
import { stateDirIn } from "../../core/git";
import type { Env } from "../../core/env";
import { runWorkerStep, type WorkerStep } from "../../commands/worker-step";
import { createStoredRuntimeContextCommand } from "../../commands/stored-runtime-context";
import { pending } from "./crew-worker-read";
import type { JoinedCrewPorts } from "./joined-crew";

export function commandPending(common: string) {
  return readdirSync(stateDirIn(common)).some(n => n.endsWith(".group.request"));
}

function material(step: WorkerStep, spec: string) {
  const { cwd, git, marker, handle, start } = step;
  const folder = resolveSpec(cwd, spec);
  const head = workerBase(marker, handle, start);
  const current = git.out(["rev-parse", "HEAD"]);
  if (typeof folder === "string" || !head || !current.ok || head !== current.value) return;
  const roots = readdirSync(cwd).sort().filter(name =>
    /^[\w-]+(?:\.test)?\.ts$/.test(name) || rootGuidance(name));
  const references = ["CLAUDE.md", "design.md", "technical.md", "code-map.md"]
    .map(file => relative(cwd, join(folder.dir, file)));
  const files = [...references, GATES_FILE, ...roots].filter(file => {
    const stat = lstatSync(join(cwd, file), { throwIfNoEntry: false });
    if (!stat) return false;
    if (!stat.isFile() || stat.nlink !== 1 || stat.size > 65536) throw Error("unverified worker material");
    return true;
  });
  const verified = committedDocuments(git, cwd, head, files);
  if (!verified) return;
  return [...verified].filter(([file]) => !references.includes(file))
    .map(([file, text]) => "### " + file + "\n" + text).join("\n");
}

export async function executeWorker(step: WorkerStep, ports: JoinedCrewPorts, command: readonly string[] | undefined, env: Env) {
  if (command) return runWorkerStep(step, command, env);
  const { cwd, handle: { session, reservation: { target: { spec, id } } } } = step;
  const started = await runWorkerStep(step, ["claim", "take", spec, id], env);
  if (!started.ok) return started;
  let files: string | undefined;
  try { files = material(step, spec); } catch { /* Unreadable or changed lane. */ }
  if (files === undefined) return workerHold("the prepared lane documents and project files");
  const pack = await createStoredRuntimeContextCommand({
    inlineReferences: true, runner: step.ownership.runner, env, binding: session, readers: ports.board.readers,
    legacySource: ports.board.legacySource, now: () => new Date().toISOString(),
  }).run(cwd, ["execute", spec, id]);
  if (!pack.includes("\nPicked: Phase " + id + " —") || !await step.active() || !step.current()) return pending;
  const end = "</spec-pack>";
  if (!pack.endsWith(end)) return workerHold("the complete phase pack");
  const { revision } = step.handle.reservation;
  return { ok: true, value: ["Workflow: reserved-worker", "execute " + spec + " " + id,
    "Candidate " + revision + " · " + cwd + " · " + step.branch + " · " + step.start, started.value,
    pack.slice(0, -end.length), "Project files for direct read-only reviewers", files, end].join("\n") } as const;
}
