import { withCaller } from "../caller-context";
import { LOCAL_CODEX } from "../sessions";
import { connectCrew } from "./ordinary-crew";
import { crewCaller } from "./caller-sessions";

interface Crew { checkout: string; revision: string }

// Acts for a Codex overseer whose own turn is over. Nothing when Codex can't be reached.
export async function withScheduledHost<T>({ checkout, revision }: Crew, owner: string, pass: () => Promise<T>, connect = connectCrew): Promise<T | undefined> {
  const connected = await connect();
  if (!connected.ok) return;
  const rpc = connected.value;
  try {
    const caller = crewCaller({ own: { id: owner, source: LOCAL_CODEX }, cwd: checkout, revision, rpc, scheduled: true });
    return await withCaller(caller, async () => {
      await caller.refresh();
      return pass();
    });
  } finally { rpc.close(); }
}
