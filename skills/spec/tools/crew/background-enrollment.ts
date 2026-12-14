import { mkdirSync } from "node:fs";
import { sameSource } from "../runtime/identity";
import { crewHost } from "../runtime/crew-host";
import type { CrewDeps } from "./deps";
import { machineIndex, type Enrollment } from "./machine-index";
import { participants } from "./machine-participants";
import type { WorkerRun } from "./worker-authority";

// Ordinary installs have no test installer to write a census. Extend the
// shared index under its existing capacity lock, preserving every member.
export function localEnrollment(directory: string, current: WorkerRun, deps: CrewDeps): Enrollment {
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const previous = machineIndex(directory);
  const { machine, session } = current.owner;
  const configured = [...(previous?.configured ?? [])];
  if (!configured.some(source => sameSource(source, session.source))) configured.push(session.source);
  const repositories = [...new Set([...(previous?.repositories ?? []), current.repository])];
  return { scope: { machine, configured, repositories }, verify(scope) {
    const observed = crewHost()?.agents() ?? deps.agents();
    const records = participants(scope, false);
    if (!observed.ok || !records || previous?.revision !== machineIndex(directory)?.revision) return;
    // Never adopt a background job with no corresponding durable launch.
    if (observed.value.some(job => job.kind === "background" && job.state !== "stopped"
      && (!job.id || !records.launches.has(job.id)))) return;
    return "reconciled";
  } };
}
