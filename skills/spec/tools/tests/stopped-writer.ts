import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const tool = (path: string) => JSON.stringify(join(import.meta.dir, path + ".ts"));

// A real command that holds its lock while a command it started runs, as a cleanup does while Git reads.
// `stop` ends only the command. The one it started lives on until `finish`.
export async function hangingCommand(repository: string, cwd: string, args: string[], { env = {}, exclusive = false } = {}) {
  const ready = join(repository, "started-" + crypto.randomUUID());
  const child = Bun.spawn([process.execPath, "-e", `
    import { dispatchLegacy } from ${tool("../runtime/legacy-writer")};
    import { treesCommand } from ${tool("../commands/trees")};
    import { withWorkspaceLease } from ${tool("../workspaces/coordination")};
    import { gitStub, asyncStubRunner } from ${tool("stub-runner")};
    const [cwd, repository, ready, exclusive, ...args] = process.argv.slice(1);
    process.argv = [process.argv[0], "spec.ts", ...args];
    const git = gitStub({ commonDir: repository, toplevel: cwd });
    const hang = () => Bun.spawnSync(["sh", "-c", 'echo $$ > "$0.tmp" && mv "$0.tmp" "$0" && exec sleep 60', ready]);
    const runner = { run: (argv, options) => argv.includes("symbolic-ref") ? (hang(), { code: 1, stdout: "", stderr: "" }) : git.run(argv, options) };
    if (exclusive) await withWorkspaceLease(cwd, git, async () => { hang(); return { ok: true, value: true }; });
    else await dispatchLegacy(cwd, args, git, async () => {
      await treesCommand(cwd, args.slice(1), { runner, asyncRunner: asyncStubRunner([]), env: process.env, home: repository, claudeHome: repository });
      return "done";
    }, { refusal: "none" });
  `, cwd, repository, ready, exclusive ? "1" : "", ...args], { env: { ...process.env, ...env }, detached: true, stdin: "ignore", stdout: "ignore", stderr: "inherit" });
  while (!existsSync(ready)) {
    if (child.exitCode !== null) throw Error("the command ended before it hung");
    await Bun.sleep(5);
  }
  const started = Number(readFileSync(ready, "utf8"));
  const finish = async () => {
    try { process.kill(started, "SIGKILL"); } catch { /* already gone */ }
    while (true) try { process.kill(started, 0); await Bun.sleep(5); } catch { return; }
  };
  return { pid: child.pid, started, finish, async stop(signal: NodeJS.Signals) { child.kill(signal); await child.exited; } };
}
