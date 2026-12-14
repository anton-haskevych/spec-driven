import { createExclusive } from "../../claims/atomic-file";
import type { Env } from "../../core/env";
import { stateDirIn } from "../../core/git";
import type { ManagedBoardDeps } from "../../commands/managed-board";
import { withWorkspaceLease, withWorkspaceReadLease } from "../../workspaces/coordination";
import { ExclusiveWriter } from "../exclusive-writer";
import { inspectCandidate } from "./candidate";
import type { Controller } from "./crew-entry-control";
import { pending } from "./crew-worker-read";
import type { ExclusiveProject } from "./exclusive-project";
import type { JoinedCrewPorts } from "./joined-crew";
import { exclusiveSession, type SessionOperation } from "./paired-session";

export async function openExclusive(project: ExclusiveProject, controller: Controller,
  ports: JoinedCrewPorts, initialize: boolean) {
  const { cwd, runner } = ports.machine;
  const { scope, initial } = project;
  const current = () => project.current() && ports.machine.observation.exclusive?.() === true;
  const lease = initialize ? withWorkspaceLease : withWorkspaceReadLease;
  const result = await lease(cwd, runner, async verify => {
    if (!verify().ok || !await controller.current() || !verify().ok) return pending;
    const binding = { ...scope, binding: controller.binding };
    if (initialize) {
      const file = stateDirIn(scope.common, "writer-floor.json");
      if (project.assignment || !initial() || !verify().ok || !current()
        || !createExclusive(file, ExclusiveWriter.bytes(binding), crypto.randomUUID())) return pending;
    }
    const floor = ExclusiveWriter.read(binding, current);
    if (!floor || !verify().ok) return pending;
    return { ok: true, value: floor } as const;
  });
  if (!result.ok) return;
  controller.exclusive = result.value;
  return result.value;
}

export async function registerExclusive(project: ExclusiveProject, controller: Controller, ports: JoinedCrewPorts,
  endpoint: string, env: Env) {
  const { exclusive, selectionId, common, cwd } = controller;
  if (!exclusive || selectionId !== controller.originalTurn) return pending;
  const { native: { own, holder }, runner } = ports.machine;
  const { generation, installations } = exclusive;
  const { spec } = project.scope;
  const deps: ManagedBoardDeps = {
    runner, own, holder, installations, exclusive, inspectCandidate, env, now: () => new Date(),
    async refreshSessions() {
      const snapshot = await project.scan(endpoint, true);
      return snapshot && await controller.current() && project.initial() ? { ok: true, value: snapshot } : pending;
    },
  };
  const perform = (operation: SessionOperation) => exclusiveSession({
    runtime: "codex", operation, own, holder, common, cwd, selectionId,
  }, deps, stateDirIn(common));
  const notice = await perform({ action: "notice", generation, spec });
  if (!notice.ok || notice.value.kind !== "notice" || notice.value.receipt.sessionVersion) return pending;
  return perform({ action: "register", mode: "overseer", generation, spec, receipt: notice.value.receipt });
}
