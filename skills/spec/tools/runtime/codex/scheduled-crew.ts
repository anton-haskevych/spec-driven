import { withCaller } from "../caller-context";
import { LOCAL_CODEX } from "../sessions";
import type { Grant } from "../../crew/run-authority";
import type { CandidateAssets } from "./candidate";
import { connectCrew } from "./ordinary-crew";
import { crewCaller } from "./caller-sessions";

export async function withScheduledHost(pkg: CandidateAssets, grant: Grant, owner: string, pass: () => Promise<void>, connect = connectCrew) {
  const connected = await connect();
  if (!connected.ok) return;
  const rpc = connected.value;
  try {
    const caller = crewCaller({ own: { id: owner, source: LOCAL_CODEX }, cwd: grant.binding.checkout, revision: pkg.revision, rpc, delegation: grant });
    return await withCaller(caller, async () => {
      await caller.refresh();
      await pass();
    });
  } finally { rpc.close(); }
}
