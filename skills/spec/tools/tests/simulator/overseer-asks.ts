import { runAction } from "../../core/run-action";
import { carryAll } from "../../crew/actions/carry-cloud";
import { launch } from "../../crew/actions/launch";
import { askToLeave } from "../../crew/actions/leave-cloud";
import type { TickPorts } from "../../crew/actions/tick";
import { lookAfterAll, take } from "../../crew/actions/tick";
import { workerRow, type CrewStore } from "../../crew/actions/worker-row";
import { admit, lastOn } from "../../crew/rules/slots";
import { cloudPorts } from "./cloud-ports";
import type { CloudWorld } from "./cloud-world";
import { PROJECT, titleOf, wanted, type Phase } from "./plan";
import type { Process, Processes } from "./processes";

interface Around {
  store: CrewStore;
  plan: readonly Phase[];
  jobs: Processes;
  cloud: CloudWorld;
  reached: Set<string>;
  ports(self: Process): TickPorts["workers"];
  settleClaims(self: Process): Promise<void>;
  // The rows of those that a person asked for.
  named: Set<string>;
  now(): number;
  newId(): string;
}

// What an overseer types because a person asked for it.
export function overseerAsks({ store, plan, jobs, cloud, reached, ports, settleClaims, named, now, newId }: Around) {
  const overseerOf = (runId: string) => store.read().runs.find(({ id }) => id === runId)?.overseer;

  // `crew launch execute …`. Nobody chose this phase for a slot.
  const launchNamed = (runId: string, which: number | string, inCloud: boolean) => {
    const by = overseerOf(runId) ?? "nobody";
    return jobs.start(by, async (self) => {
      const workers = ports(self);
      await lookAfterAll({ by, store, workers });
      await settleClaims(self);
      const seen = store.read(), run = seen.runs.find(({ id }) => id === runId)!, free = wanted(plan, seen, run);
      const choice = typeof which === "string" ? free.find(({ phase }) => phase === which) : free[which % Math.max(1, free.length)];
      if (!choice) return;
      const { spec, phase: target } = choice;
      if (seen.claims.some((claim) => claim.spec === spec && claim.phase === target)) return;
      const work = { project: PROJECT, kind: "execute", spec, target } as const, id = newId();
      const taken = take(store, (crews) => admit(crews, by, { ...work, id, run: runId, host: "claude", title: titleOf({ spec: work.spec, id: target }), sender: self.id, previous: lastOn(seen, work), named: true, ...(inCloud && { cloud: true as const, profile: { home: "/claude" } }) }, now()));
      named.add(id);
      if (taken.kind === "admitted") await runAction(workerRow(store, by, id), launch(workers));
    });
  };

  return {
    launchNamed,
    launchInCloud: (runId: string, which: number) => launchNamed(runId, which, true),
    // `crew give-up`, or `crew launch` without --cloud. Without an overseer nobody ticks for that crew.
    leaveCloud(id: string, why: "stopped" | "back") {
      const { run = "" } = store.read().workers.find((worker) => worker.id === id)!, overseer = overseerOf(run), by = overseer ?? "nobody";
      return jobs.start(by, async (self) => {
        const workers = ports(self), row = workerRow(store, by, id), { mind } = cloud.lineOf(row.read()!);
        await askToLeave(workers, row, { why }, { confirmed: Math.max(0, ...mind.known), atOnce: overseer === undefined });
        if (overseer === undefined) await carryAll(cloudPorts(self, { cloud, jobs, store, reached, workers }), { store, by, run });
      });
    },
  };
}
