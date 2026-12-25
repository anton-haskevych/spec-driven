import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { localDaemon } from "../runtime/codex/daemon";
import { createTree } from "./tree";
import { describe, expect, test } from "bun:test";
import { defaultBranch, runAll, systemAsyncRunner, systemRunner, type AsyncRunner, type RunResult } from "../core/run";
import { asyncStubRunner, stubRunner } from "./stub-runner";

describe("systemRunner", () => {
  test("returns exit code and output of an argv command, without a shell", () => {
    const result = systemRunner.run(["printf", "%s", "$HOME"]);
    expect(result).toEqual({ code: 0, stdout: "$HOME", stderr: "" });
  });

  test("every Git command skips the file monitor and keeps its arguments and other settings", async () => {
    const tree = createTree("git-monitor-");
    try {
      const git = join(tree.root, "git");
      writeFileSync(git, '#!/bin/sh\nprintf "%s" "$* | $GIT_CONFIG_COUNT $GIT_CONFIG_KEY_0=$GIT_CONFIG_VALUE_0 $GIT_CONFIG_KEY_1=$GIT_CONFIG_VALUE_1"\n', { mode: 0o755 });
      const kept = { GIT_CONFIG_COUNT: "1", GIT_CONFIG_KEY_0: "user.name", GIT_CONFIG_VALUE_0: "a" };
      for (const runner of [systemRunner, systemAsyncRunner]) {
        for (const command of ["--no-optional-locks status --porcelain -z", "add -- status --porcelain"])
          expect((await runner.run([git, ...command.split(" ")], { env: kept })).stdout)
            .toBe(command + " | 2 user.name=a core.fsmonitor=false");
      }
    } finally { tree.cleanup(); }
  });

  test("from a source checkout nothing is pushed and no folder removed in a real project, only in a throwaway one", async () => {
    const tree = createTree("git-real-");
    try {
      const git = join(tree.root, "git"), ran = join(tree.root, "ran");
      writeFileSync(git, `#!/bin/sh\n[ "$1" = remote ] && printf "origin\\t%s (push)\\n" "$URL" && exit 0\necho "$*" >> ${ran}\n`, { mode: 0o755 });
      const push = "push --porcelain origin a:refs/heads/a", remove = "-c status.showUntrackedFiles=normal worktree remove /trees/a", look = "status --porcelain";
      for (const runner of [systemRunner, systemAsyncRunner]) {
        const seen = async (URL: string) => {
          writeFileSync(ran, "");
          for (const command of [push, remove, look]) {
            const { code, stderr } = await runner.run([git, ...command.split(" ")], { env: { URL } });
            if (code) expect(stderr).toStartWith("error: ");
          }
          return readFileSync(ran, "utf8").trim().split("\n");
        };
        for (const real of ["https://github.com/acme/app.git", "git@github.com:acme/app.git", "ssh://git@host/app"]) expect(await seen(real)).toEqual([look]);
        for (const throwaway of ["/tmp/origin.git", "../origin.git", "file:///tmp/origin.git"]) expect(await seen(throwaway)).toEqual([push, remove, look]);
      }
    } finally { tree.cleanup(); }
  });

  test("merges extra env over the current environment", () => {
    const result = systemRunner.run(["sh", "-c", 'printf "%s:%s" "$SPEC_RUN_PROBE" "${PATH:+path}"'], { env: { SPEC_RUN_PROBE: "x" } });
    expect(result.stdout).toBe("x:path");
  });

  test("kills a command that outlives timeoutMs and says so in stderr", () => {
    const started = performance.now();
    const result = systemRunner.run(["sleep", "5"], { timeoutMs: 200 });
    expect(performance.now() - started).toBeLessThan(2_000);
    expect(result.code).not.toBe(0);
    expect(result.stderr).toBe("timed out after 200 ms");
  });

  test("turns a missing binary into exit code 127 instead of throwing", () => {
    const result = systemRunner.run(["spec-driven-no-such-binary"]);
    expect(result.code).toBe(127);
  });
});

describe("systemAsyncRunner", () => {
  test("a configured deadline preserves actual stderr and successful exits", async () => {
    const options = { timeoutMs: 5_000, boundOutput: true as const };
    expect(await systemAsyncRunner.run(["printf", "ready"], options)).toEqual({ code: 0, stdout: "ready", stderr: "" });
    expect(await systemAsyncRunner.run(["sh", "-c", "printf denied >&2; exit 9"], options))
      .toEqual({ code: 9, stdout: "", stderr: "denied" });
  });

  test("an independent SIGTERM before the deadline is not a timeout", async () => {
    const result = await systemAsyncRunner.run(["sh", "-c", "printf stopped >&2; kill -TERM $$"], { timeoutMs: 5_000 });
    expect(result.code).not.toBe(0);
    expect(result.stderr).toBe("stopped");
  });

  test("returns exit code and output of an argv command, without a shell", async () => {
    const result = await systemAsyncRunner.run(["sh", "-c", 'printf "%s" "$SPEC_RUN_PROBE"; printf err >&2; exit 3'], { env: { SPEC_RUN_PROBE: "$HOME" } });
    expect(result).toEqual({ code: 3, stdout: "$HOME", stderr: "err" });
  });

  test("decodes both pipes as UTF-8, including a BOM and malformed bytes", async () => {
    const command = String.raw`printf '\357\273\277💃'; printf 'β\377' >&2`;
    expect(await systemAsyncRunner.run(["sh", "-c", command])).toEqual({ code: 0, stdout: "💃", stderr: "β�" });
  });

  test("runs in cwd", async () => {
    const result = await systemAsyncRunner.run(["pwd"], { cwd: "/" });
    expect(result.stdout.trim()).toBe("/");
  });

  test("kills a command that outlives timeoutMs and says so in stderr", async () => {
    const started = performance.now();
    const result = await systemAsyncRunner.run(["sleep", "5"], { timeoutMs: 200 });
    expect(performance.now() - started).toBeLessThan(2_000);
    expect(result.code).not.toBe(0);
    expect(result.stderr).toBe("timed out after 200 ms");
  });

  test("turns a missing binary into exit code 127 instead of rejecting", async () => {
    const result = await systemAsyncRunner.run(["spec-driven-no-such-binary"]);
    expect(result.code).toBe(127);
  });
});

describe("runAll", () => {
  function gatedRunner() {
    let running = 0;
    let peak = 0;
    const runner: AsyncRunner = {
      async run(argv) {
        running++;
        peak = Math.max(peak, running);
        await Bun.sleep(Number(argv[1]));
        running--;
        return { code: 0, stdout: argv[0] ?? "", stderr: "" };
      },
    };
    return { runner, peak: () => peak };
  }

  test("keeps results in job order whatever order they finish in", async () => {
    const { runner } = gatedRunner();
    const results = await runAll(runner, [{ argv: ["a", "30"] }, { argv: ["b", "1"] }, { argv: ["c", "10"] }], 3);
    expect(results.map((result) => result.stdout)).toEqual(["a", "b", "c"]);
  });

  test("never runs more jobs at once than the concurrency cap", async () => {
    const { runner, peak } = gatedRunner();
    await runAll(runner, Array.from({ length: 9 }, (_, index) => ({ argv: [String(index), "5"] })), 3);
    expect(peak()).toBe(3);
  });

  test("turns a job that throws into a 127 result instead of rejecting", async () => {
    const runner: AsyncRunner = {
      run: async (argv) => {
        if (argv[0] === "boom") throw new Error("spawn failed");
        return { code: 0, stdout: "ok", stderr: "" };
      },
    };
    const results = await runAll(runner, [{ argv: ["boom"] }, { argv: ["fine"] }], 2);
    expect(results).toEqual([{ code: 127, stdout: "", stderr: "spawn failed" }, { code: 0, stdout: "ok", stderr: "" }]);
  });

  test("passes each job's options through", async () => {
    const runner = asyncStubRunner([[["git"], { stdout: "x" }]]);
    const results: RunResult[] = await runAll(runner, [{ argv: ["git", "status"], options: { cwd: "/w" } }], 8);
    expect(results[0]?.stdout).toBe("x");
    expect(runner.calls).toEqual([{ argv: ["git", "status"], cwd: "/w" }]);
  });

  test("returns nothing for no jobs", async () => {
    expect(await runAll(asyncStubRunner([]), [], 8)).toEqual([]);
  });
});

describe("defaultBranch", () => {
  test("reads origin/HEAD", () => {
    const runner = stubRunner([[["git", "symbolic-ref"], { stdout: "origin/trunk\n" }]]);
    expect(defaultBranch("/repo", runner)).toBe("trunk");
  });

  test("asks the REST API of GitHub when origin/HEAD is unset", () => {
    const runner = stubRunner([[["gh", "api", "repos/{owner}/{repo}"], { stdout: "main\n" }]]);
    expect(defaultBranch("/repo", runner)).toBe("main");
  });

  test("gives up when neither answers", () => {
    expect(defaultBranch("/repo", stubRunner([]))).toBeUndefined();
  });
});

test.each(["exit 0", "exec sleep 10"])("discovery rejects a retained pipe after %s before releasing its holder", async end => {
  const tree = createTree("discovery-");
  const release = join(tree.root, "release");
  const done = join(tree.root, "done");
  const script = `(n=0; while [ ! -e "$1" ] && [ "$n" -lt 250 ]; do sleep .02; n=$((n+1)); done; touch "$2") >&2 &
printf '%s' '{"status":"running","cliVersion":"1.0.0","appServerVersion":"2.0.0","socketPath":"/tmp/fake.sock"}'
${end}`;
  const runner: AsyncRunner = {
    run: (_, options) => systemAsyncRunner.run(["sh", "-c", script, "sh", release, done], { ...options, timeoutMs: 200 }),
  };
  try {
    const daemon = await localDaemon(runner);
    expect(daemon.ok ? "" : daemon.reason).toMatch(end === "exit 0" ? /output drain.*\d+ ms/ : /process exit.*\d+ ms/);
    expect(existsSync(done)).toBeFalse();
  } finally {
    writeFileSync(release, "");
    for (let i = 0; i < 100 && !existsSync(done); i++) await Bun.sleep(10);
    const stopped = existsSync(done);
    tree.cleanup();
    expect(stopped).toBeTrue();
  }
}, 6000);
