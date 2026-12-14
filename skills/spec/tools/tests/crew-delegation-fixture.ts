import type { Tree } from "./tree";
import type { capacityFixture } from "./crew-capacity-fixture";
import { runText, workerPassFixture } from "./crew-worker-lifecycle-fixture";
import { delegationFixture } from "./worker-delegation-fixture";

export function recordDelegation(f: ReturnType<typeof workerPassFixture>) {
  const support = delegationFixture(f.controller.installation.source);
  f.authority.delegation = support;
  return support;
}

export function candidate(root: Tree, machine: ReturnType<typeof capacityFixture>) {
  const { common, cwd: projectDir, runner, worker: path } = machine;
  const base = { branch: "main", url: "/origin", head: "b".repeat(40) };
  const f = workerPassFixture(root, { common, projectDir, runner }, runText, { path, base, head: "a".repeat(40) });
  f.authority.read = machine.reader;
  f.sample.inputs.snapshot.sessions = machine.live.snapshot.sessions;
  return f;
}
