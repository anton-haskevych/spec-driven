import { delegateAfterSelection } from "./coordinator-start";
import { readStoppedWorkers } from "../../runtime/codex/worker-capacity";
import { systemCrewDeps, type CrewDeps } from "../../crew/deps";
import { launchRequest } from "../../launch/request";
import { launchTitle } from "../../launch/title";
import { claudeCrew } from "../../runtime/claude/crew";
import { crewHost, type CrewRuntime } from "../../runtime/crew-host";

export function executionDeps(): CrewDeps {
  return { ...systemCrewDeps(readStoppedWorkers), afterSelection: delegateAfterSelection };
}

export function crewRuntime({ runner, env, claudeHome, asyncRunner, scheduledRuntime, pass }: Pick<CrewDeps, "scheduledRuntime" | "pass" | "runner" | "asyncRunner" | "env" | "claudeHome">): CrewRuntime {
  const host = crewHost();
  if (scheduledRuntime) return scheduledRuntime;
  if (pass && !host) throw Error("Missing scheduled host");
  if (!host) return claudeCrew(runner, env, claudeHome, asyncRunner);
  return {
    version: () => undefined,
    prepare(cwd, args) {
      const request = launchRequest(args);
      if (!request.ok) return request;
      const { spec, subCommand, target } = request.value;
      const title = launchTitle(spec, subCommand, target);
      return { ok: true, value: { title, start: (_, brief, saveRoot, send) => host.launch({ cwd, title, brief, args, saveRoot, send }) } };
    },
    report: id => host.lastTurn(id),
    // Completed native chats stay in history.
    stop() {},
  };
}
