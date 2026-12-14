import { join } from "node:path";
import { installedMachine } from "../../../runtime/codex/installed-machine";
import { runCodexCommand } from "../../../codex";
import type { Runner } from "../../../core/run";
import { joinedPorts, type Input } from "../../crew-joined-ports";
import { isolatedAsyncRunner, isolatedRunner } from "../../git-repo";

// A completely new command process gets only the external observations. No
// controller, approval, worker or continuation closure crosses the restart.
if (import.meta.main) {
  const data: Input & { census?: { directory: string; generation: string; origin: string }; request: string; boardSources: Input["snapshot"]["coverage"][number]["source"][] } = JSON.parse(await Bun.stdin.text());
  const runner: Runner = { run(args, opts) {
    if (args[0] !== "git") throw Error("unexpected subprocess");
    return isolatedRunner.run(args, opts);
  } };
  const { crew, assets } = joinedPorts(data, runner, isolatedAsyncRunner);
  crew.board.readers = crew.board.readers.filter(r => data.boardSources.some(s => s.key === r.source.key && s.runtime === r.source.runtime));
  if (data.census) {
    const { directory, generation, origin } = data.census;
    const { native, cwd, delegation } = crew.machine;
    const reader = crew.board.readers[0];
    const restored = reader && installedMachine({ native, runner, cwd, delegation, reader, spec: "alpha", generation, origin }, directory);
    if (!restored || !restored.observation.exclusive?.()) throw Error("lost machine membership during restart");
    crew.machine = restored;
  }
  delete crew.machine.enrollment;
  const args = ["--request", data.request, "--skill", join(assets.root, "skills/spec/SKILL.md"),
    "--revision", assets.revision, "--legacy-project", data.cwd];
  const result = await runCodexCommand(args, data.cwd, {
    crew, runner, assets, env: { CODEX_THREAD_ID: crew.machine.native.own.id }, now: () => new Date().toISOString(),
    observe: async () => { throw Error("unexpected pilot"); },
  });
  console.log(JSON.stringify(result));
}
