import { withSessionHost } from "../crew-host";
import { LOCAL_CODEX } from "../sessions";
import type { Grant } from "../../crew/run-authority";
import type { CandidateAssets } from "./candidate";
import { connectCrew } from "./ordinary-crew";
import { nativeCrew } from "./native-crew";

export async function withScheduledHost(pkg: CandidateAssets, grant: Grant, owner: string, pass: () => Promise<void>, connect = connectCrew) {
  const connected = await connect();
  if (!connected.ok) return;
  const rpc = connected.value;
  try {
    const host = nativeCrew({ own: { id: owner, source: LOCAL_CODEX }, cwd: grant.binding.checkout, revision: pkg.revision, rpc, delegation: grant });
    return await withSessionHost(host, async () => {
      await host.refresh();
      await pass();
    });
  } finally { rpc.close(); }
}
