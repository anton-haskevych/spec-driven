import type { WorkerHandle } from "../../crew/worker-ownership";
import { withSessionHost } from "../crew-host";
import { LOCAL_CODEX } from "../sessions";
import { jobInventory } from "../claude/job-inventory";
import { systemRunner } from "../../core/run";
import { readReservations } from "../../crew/machine-participants";
import type { Grant } from "../../crew/run-authority";
import type { CandidateAssets } from "./candidate";
import { connectCrew } from "./ordinary-crew";
import { nativeCrew } from "./native-crew";

export async function withScheduledHost(pkg: CandidateAssets, grant: Grant, owner: string, pass: () => Promise<void>,
  current: (handle: WorkerHandle) => boolean, connect = connectCrew) {
  const connected = await connect();
  if (!connected.ok) return;
  const rpc = connected.value;
  try {
    const { repository, checkout: cwd, generation } = grant.binding;
    const workers = () => (readReservations(repository) ?? []).flatMap(row =>
      row.state === "owned" && row.handle.reservation.generation === generation ? [row.handle] : []);
    const host = nativeCrew({ own: { id: owner, source: LOCAL_CODEX }, cwd, ...pkg, workers, rpc, delegation: grant });
    host.inventory = (home, bound) => jobInventory(home, bound, systemRunner);
    host.recovery = current;
    return await withSessionHost(host, async () => {
      await host.refresh();
      await pass();
    });
  } finally { rpc.close(); }
}
