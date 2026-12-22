import { gitTestsSelected, sweepRefusal } from "./sweep-limit";

// Bun hides the command line from a preload, so read it from the process table. If that fails, the run goes ahead.
if (process.env.SPEC_GIT_SWEEP !== "1") {
  const argsOf = (pid: number) => {
    try {
      return Bun.spawnSync(["ps", "-ww", "-o", "args=", "-p", String(pid)]).stdout.toString().trim().split(/\s+/);
    } catch { return []; }
  };
  const own = argsOf(process.pid);
  const args = own.includes("--test-worker") ? argsOf(process.ppid) : own;
  if (args.includes("test")) {
    const files = [...new Bun.Glob("skills/**/*.test.ts").scanSync({ cwd: process.cwd() })].filter(file => !file.includes("/fixtures/"));
    const refusal = sweepRefusal(gitTestsSelected(args, files));
    if (refusal) {
      console.error(refusal);
      process.exit(1);
    }
  }
}
