import type { Env } from "../../core/env";
import type { Runner } from "../../core/run";
import { launchInBackground } from "../../launch/background";
import { sessionLaunch } from "../../launch/command-line";
import { lastTurnText } from "../../sessions/transcript";
import type { CrewRuntime } from "../crew-host";

export function claudeCrew(runner: Runner, env: Env, home: string): CrewRuntime {
  return {
    version() {
      const result = runner.run(["claude", "--version"]);
      return result.code === 0 ? result.stdout.trim().split(/\s+/)[0] : undefined;
    },
    prepare(cwd, args) {
      const launch = sessionLaunch(cwd, args, env);
      if (!launch.ok) return launch;
      return { ok: true, value: { title: launch.value.title,
        start: async file => launchInBackground(launch.value, file, [], runner) } };
    },
    report: (id, session) => lastTurnText(home, session ?? id),
    stop(id) {
      runner.run(["claude", "stop", id]);
      runner.run(["claude", "rm", id]);
    },
  };
}
