import { expect, test } from "bun:test";
import type { CrewCheck } from "./support/crew/managed-check";
import { crewStatusReport } from "./support/crew/managed-status";
import type { WorkerHandle } from "../crew/worker-ownership";
import { offer } from "./crew-tick-fixture";

function worker(slot: number): WorkerHandle {
  const request = offer("alpha", String(slot)).request;
  return {
    session: { source: request.source, id: "private-session-" + slot }, turn: "private-turn-" + slot,
    reservation: { ...request, slot, repository: "/project/.git", run: "alpha", generation: "one", launchKey: "key-" + slot },
  };
}

test.each(["outcome-unknown", "owned"] as const)("only the unresolved %s slot reports uncertainty", state => {
  const handle = worker(2);
  const check: CrewCheck = {
    state: "running", kind: "reconcile", offers: [], reviews: [], blocked: true,
    workers: [
      { kind: "wait", capacity: "hold", worker: { state: "owned", handle: worker(1) } },
      { kind: "reconcile", capacity: "hold", worker: state === "owned" ? { state, handle }
        : { state, reservation: handle.reservation } },
    ],
  };
  const report = crewStatusReport("alpha", check);
  expect(report.split("\n").slice(1, 4)).toEqual([
    "Slot 1 held · alpha phase 1 (codex) · wait",
    "Slot 2 held · alpha phase 2 (codex) · reconcile",
    "  Worker status uncertain. Keep this slot held.",
  ]);
  expect(report).not.toContain("private-");
});
