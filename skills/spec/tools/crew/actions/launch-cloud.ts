import type { Result } from "../../core/result";
import type { StartRequest } from "../../runtime/worker-host";
import type { CloudRun } from "../rules/cloud-run";
import type { Worker } from "../rules/crews";
import type { LaunchPorts, PlacementResult } from "./launch";

// How a worker gets its place in Claude's cloud. It can take no claim and make no branch there, so its launch does both for
// it. The launch action goes on from here as for any other worker, and a step that fails gives the place back: the claim
// goes with the next settling, and the branch with the last look at it.

export type LaunchObjection = string | { kind: "workspace"; reason: string };

export interface CloudSteps {
  // The phase's folder on this computer, where its work comes home. Refused with edits the cloud can't see.
  folder(worker: Worker): Promise<PlacementResult>;
  // The board again, now that the folder is there. It refuses a phase that is claimed, so it comes before our own claim.
  objection(worker: Worker): Promise<LaunchObjection | undefined>;
  claim(worker: Worker): Promise<Result<void>>;
  // Brings the phase's branch to origin. Answers with its commit, where the worker begins.
  publish(worker: Worker): Promise<Result<string>>;
  brief(worker: Worker, instructions: readonly string[]): Promise<Result<StartRequest>>;
  // Makes the worker's own branch at that commit. A second time changes nothing.
  cut(worker: Worker, run: CloudRun & { base: string }): Promise<Result<void>>;
}

const refuse = (reason: string) => ({ ok: false, reason } as const);

export function cloudLaunch({ folder, objection, claim, publish, brief, cut }: CloudSteps, now: () => number): Pick<LaunchPorts, "place" | "request"> {
  return {
    async place(worker) {
      const placed = await folder(worker);
      if (!placed.ok || !worker.cloud) return placed;
      const there = { ...worker, ...placed.value };
      const against = await objection(there);
      if (typeof against === "string") return refuse(against);
      if (against) return { ok: false, reason: against.reason, interrupted: placed.value };
      const claimed = await claim(there);
      if (!claimed.ok) return claimed;
      const base = await publish(there);
      if (!base.ok) return base;
      const launch = { ...placed.value.launch, head: base.value };
      return { ok: true, value: { ...placed.value, launch, claimedAt: now(), cloud: { ...worker.cloud, base: base.value } } };
    },
    async request(worker, instructions) {
      const { cloud } = worker;
      if (cloud?.base === undefined) return refuse("nobody knows where it begins");
      const request = await brief(worker, instructions);
      if (!request.ok) return request;
      const made = await cut(worker, { ...cloud, base: cloud.base });
      return made.ok ? request : made;
    },
  };
}
