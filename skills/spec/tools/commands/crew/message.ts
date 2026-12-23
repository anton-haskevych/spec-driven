import { join } from "node:path";
import { parseArgs } from "node:util";
import type { Result } from "../../core/result";
import { runFileStore, systemCrewDeps, type CrewDeps, type RunFileStore } from "../../crew/deps";
import { tellWorker, type Telling } from "../../crew/tell-worker";
import { SPEC_NAME } from "../../launch/title";
import { inspectCandidate } from "../../runtime/codex/candidate";
import { workerHosts } from "./worker-hosts";

export const CREW_MESSAGE_USAGE = "crew message <id> \"<text>\" [--resume] [--spec <spec>]";

export async function crewMessage(store: Result<RunFileStore>, args: readonly string[], deps: CrewDeps, plugin: Telling["plugin"], expected?: string): Promise<string> {
  const [id, text, option] = args;
  const resume = option === "--resume";
  if (!id || !text?.trim() || args.length !== (resume ? 3 : 2)) throw Error("crew message <job-id> <text> [--resume]");
  if (!store.ok) throw Error(store.reason);
  return tellWorker(deps, { store: store.value, id, text, resume, plugin, expected });
}

function parseMessage(args: readonly string[]) {
  try {
    const { values, positionals } = parseArgs({ args: [...args], allowPositionals: true, options: { resume: { type: "boolean" }, spec: { type: "string" } } });
    const { spec, resume } = values;
    return positionals.length === 2 && (spec === undefined || SPEC_NAME.test(spec)) ? { spec, told: [...positionals, ...(resume ? ["--resume"] : [])] } : undefined;
  } catch { return; }
}

// The same command in a Claude session, where a refusal is one line of output.
export async function messageFromClaude(projectDir: string, args: readonly string[], deps: CrewDeps = systemCrewDeps(workerHosts)): Promise<string> {
  const parsed = parseMessage(args);
  if (!parsed) return "usage: " + CREW_MESSAGE_USAGE;
  const plugin = inspectCandidate(join(import.meta.dir, "../../../../.."));
  if (!plugin.ok) return "crew message: " + plugin.reason;
  try {
    return await crewMessage(runFileStore(projectDir, deps.runner, parsed.spec), parsed.told, deps, plugin.value);
  } catch (error) { return "crew message: " + (error instanceof Error ? error.message : String(error)); }
}
