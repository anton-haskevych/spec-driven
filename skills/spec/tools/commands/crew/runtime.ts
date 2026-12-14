import type { CrewDeps } from "../../crew/deps";
import { launchRequest } from "../../launch/request";
import { launchTitle } from "../../launch/title";
import { claudeCrew } from "../../runtime/claude/crew";
import { crewHost, type CrewRuntime } from "../../runtime/crew-host";

export function crewRuntime({ runner, env, claudeHome }: Pick<CrewDeps, "runner" | "env" | "claudeHome">): CrewRuntime {
  const host = crewHost();
  if (!host) return claudeCrew(runner, env, claudeHome);
  return {
    version: () => undefined,
    prepare(cwd, args) {
      const request = launchRequest(args);
      if (!request.ok) return request;
      const { spec, subCommand, target } = request.value;
      const title = launchTitle(spec, subCommand, target);
      return { ok: true, value: { title, start: (_, brief) => host.launch({ cwd, title, brief, args }) } };
    },
    report: id => host.lastTurn(id),
    // Native jobs have already been archived and read back before release.
    stop() {},
  };
}
