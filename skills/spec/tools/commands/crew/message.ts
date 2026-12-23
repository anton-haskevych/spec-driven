import type { Result } from "../../core/result";
import type { CrewDeps, RunFileStore } from "../../crew/deps";
import { tellWorker, type Telling } from "../../crew/tell-worker";

export async function crewMessage(store: Result<RunFileStore>, args: readonly string[], deps: CrewDeps, plugin: Telling["plugin"], expected?: string): Promise<string> {
  const [id, text, option] = args;
  const resume = option === "--resume";
  if (!id || !text?.trim() || args.length !== (resume ? 3 : 2)) throw Error("crew message <job-id> <text> [--resume]");
  if (!store.ok) throw Error(store.reason);
  return tellWorker(deps, { store: store.value, id, text, resume, plugin, expected });
}
