import { readStoppedWorkers } from "../../runtime/codex/worker-capacity";
import { systemCrewDeps, type CrewDeps } from "../../crew/deps";
import { launchRequest } from "../../launch/request";
import { launchTitle } from "../../launch/title";
import { claudeCrew } from "../../runtime/claude/crew";
import { crewHost, type CrewRuntime } from "../../runtime/crew-host";

export function executionDeps() {
  return systemCrewDeps(readStoppedWorkers);
}

export function crewRuntime({ runner, env, claudeHome, asyncRunner }: Pick<CrewDeps, "runner" | "asyncRunner" | "env" | "claudeHome">): CrewRuntime {
  const host = crewHost();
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
