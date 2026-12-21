import { existsSync, mkdirSync } from "node:fs";
import { sameSource } from "../runtime/identity";
import { ordinaryCapacity } from "./ordinary-capacity";
import type { CrewDeps } from "./deps";
import { reconcileEnrollment, machineIndex, type Enrollment } from "./machine-index";
import type { WorkerRun } from "./worker-authority";

type Assignment = Pick<WorkerRun, "run" | "repository" | "generation"> & { owner: Omit<WorkerRun["owner"], "user"> };

// Ordinary installs have no test installer to write a census. Extend the
// shared index under its existing capacity lock, preserving every member.
export function localEnrollment(directory: string, current: Assignment, deps: CrewDeps): Enrollment {
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  reconcileEnrollment(directory);
  const { previous, scope } = enrollmentScope(directory, current.repository, current.owner, deps);
  let problem: string | undefined;
  return { ordinary: true, get problem() { return problem; }, scope, verify(scope) {
    const read = ordinaryCapacity(previous?.claudeHome ? { ...scope, epoch: previous.epoch } : scope, current, deps, { workers: 0, babysitters: 0 });
    if (!read.ok) problem = read.reason;
    if (read.ok && previous?.revision === machineIndex(directory)?.revision) return "reconciled";
  } };
}

export function enrollmentScope(directory: string, repository: string, owner: Assignment["owner"], deps: CrewDeps) {
  const previous = machineIndex(directory);
  const { machine, session } = owner;
  const configured = [...(previous?.configured ?? [])];
  if (!configured.some(source => sameSource(source, session.source))) configured.push(session.source);
  const repositories = [...new Set([...(previous?.repositories ?? []), repository])];
  const claudeHome = deps.machine?.inventory && existsSync(deps.claudeHome) ? deps.claudeHome : undefined;
  return { previous, scope: { machine, configured, repositories, ...(claudeHome && { claudeHome }) } };
}
