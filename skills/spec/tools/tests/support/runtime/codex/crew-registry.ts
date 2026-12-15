import type { Result } from "../../../../core/result";
import type { Runner } from "../../../../core/run";
import { prepareMachine, type Enrollment } from "../../../../crew/machine-index";
import { participants } from "../../../../crew/machine-participants";
import { LOCAL_CODEX } from "../../../../hooks/codex-scope";
import { sameSource } from "../../../../runtime/identity";
import type { CrewRequest } from "./crew-entry-control";
import { registryReader, type CapacityReader, type Native } from "./crew-registry-read";
import { pending, type CrewWorkerAuthority } from "./crew-worker-read";
import type { CodexInstallationReader } from "../../../../runtime/codex/installation";

export interface InstalledMachine {
  directory: string;
  trial?: {
    spec: string;
    generation: string;
    preview(): ReturnType<CapacityReader["observe"]>;
    retirement?: { current(): Promise<boolean>; verified(completed: boolean): boolean; finish?: (initialTip: string, board: import("../../../../record/view").RecordView, valid: () => boolean) => Promise<boolean> };
  };
  retire?(): Promise<boolean>;
  enrollment?: Enrollment;
  cwd: string;
  native: Native;
  runner: Runner;
  observation: Omit<CapacityReader, "expected">;
  delegation?: CrewWorkerAuthority["delegation"];
  assignment?: import("../../../../crew/worker-ownership").WorkerHandle;
}

// The catalog alone does not authorize observation of either host.
export async function installedCrewRegistry(
  request: Pick<CrewRequest, "action" | "spec" | "mode">,
  _catalog?: CodexInstallationReader, machine?: InstalledMachine,
): Promise<Result<CrewWorkerAuthority>> {
  if (!machine || (request.mode !== undefined && request.mode !== "hold")) return pending;
  const { directory, cwd, native, runner, observation, delegation } = machine;
  try {
    if (machine.trial && (request.spec !== machine.trial.spec || request.action !== "run")) return pending;
    if (machine.trial && !observation.exclusive?.()) {
      if (!machine.enrollment) return pending;
      await machine.trial.preview();
    }
    const index = prepareMachine(directory, native.common, runner, machine.enrollment);
    if (!index || (machine.trial && !observation.exclusive?.()) || index.machine !== native.holder.host || !index.repositories.includes(native.common)
      || !index.configured.some(s => sameSource(s, LOCAL_CODEX)) || !participants(index)) return pending;
    const read = registryReader(cwd, request.spec, native, {
      runner, assignment: machine.assignment, capacity: {
        expected: index, directory, exclusive: observation.exclusive,
        observe: (sample, scope) => observation.observe(sample, scope),
        current: () => observation.current() },
    });
    return { ok: true, value: { sharedMachineDir: directory, read, delegation } };
  } catch { return pending; }
}
