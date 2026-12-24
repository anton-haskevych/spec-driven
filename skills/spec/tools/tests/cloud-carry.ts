import { realpathSync } from "node:fs";
import { carryCloudWork } from "../commands/crew/cloud-ports";
import { crewWorkers } from "../commands/crew/crew-workers";
import { digest } from "../core/digest";
import { projectCrews } from "../crew/project-crews";
import type { CloudRun } from "../crew/rules/cloud-run";
import type { CrewRun, Worker } from "../crew/rules/crews";
import { dropUnsaid, unsaidIn } from "../crew/run-notes";
import { openHub } from "../hub/open";
import { sendThrough } from "../runtime/gated-send";
import { bringUpToDate } from "../sync/bring-up-to-date";
import { crewDepsOn, forbiddenCloud } from "./crew-fake-deps";
import { isolatedRunner } from "./git-repo";
import { valueOf } from "./hub-fixture";
import { sendsHere } from "./send-here";

// A crew with one cloud worker in a real repository. Claude's cloud only notes what it was told.
export function crewWithCloudWorkers(dir: string, at: { branch: string; now: Date }) {
  const root = realpathSync(dir), told: string[] = [], hub = valueOf(openHub());
  const deps = { ...crewDepsOn(isolatedRunner, { now: () => at.now, env: { CLAUDE_CODE_SESSION_ID: "s-overseer" } }), seams: sendsHere(isolatedRunner) };
  deps.hosts = { ...deps.hosts, "claude-cloud": { ...forbiddenCloud,
    list: async (known) => known.map(({ id }) => ({ id, facts: { runtime: "claude-cloud", pushes: { unread: "nobody asked" } } })),
    async send(_, { text, resume }, gate) {
      const sent = await sendThrough(gate, { resume, turns: "", boundary: "", input: digest(text) }, async () => void told.push(text));
      return "refused" in sent ? { kind: "not-delivered", reason: sent.refused } : { kind: "delivered", turn: "sent" };
    } } };
  const crews = valueOf(projectCrews(hub, root, isolatedRunner, () => at.now.getTime()));
  const run: CrewRun = { id: "crew-alpha", project: crews.project, commonDir: crews.commonDir, spec: "alpha", overseer: "s-overseer", runner: "anton", state: "running", workers: 1, babysitters: 1, startedAt: 0 };
  const change = (edit: (workers: readonly Worker[]) => Worker[]) => valueOf(crews.store.change((all) => ({ ok: true, value: { ...all, workers: edit(all.workers) } })));
  valueOf(crews.store.change((all) => ({ ok: true, value: { ...all, runs: [...all.runs, run] } })));
  return {
    told,
    // As its launch leaves it. `launch`: the first part of its id.
    add(launch: string, target: string, base: string, more: Partial<CloudRun> = {}) {
      const id = `${launch}-0000`, cloud: CloudRun = { branch: `cloud/alpha-${target}-${launch}`, session: "session_01", base, ...more };
      change((workers) => [...workers, { id, project: crews.project, run: run.id, host: "claude", kind: "execute", spec: "alpha", target, title: `alpha execute ${target}`, madeAt: workers.length, state: "started",
        session: `cloud-${launch}`, cwd: root, branch: at.branch, cloud }]);
      return {
        branch: cloud.branch,
        row: () => crews.store.read().workers.find((worker) => worker.id === id)!,
        leaves: () => change((workers) => workers.map((worker) => worker.id === id ? { ...worker, cloud: { ...worker.cloud!, leaves: { by: at.now.getTime(), why: "back" } } } : worker)),
        lookAgain: () => change((workers) => workers.map((worker) => { const { swept: _, ...unswept } = worker.cloud!; return worker.id === id ? { ...worker, cloud: unswept } : worker; })),
      };
    },
    async carry(): Promise<string[]> {
      // What confirms a message is what a round saw.
      await bringUpToDate(root, deps, { every: 0, now: () => at.now.getTime() });
      const report = { done: [], forYou: [] as string[] };
      await carryCloudWork({ crews, deps, run: run.id, by: "s-overseer" }, crewWorkers(crews, root, deps), report);
      const lines = valueOf(unsaidIn(hub, run.id));
      valueOf(dropUnsaid(hub, run.id, lines));
      return [...report.forYou, ...lines];
    },
    close: () => hub.close(),
  };
}
