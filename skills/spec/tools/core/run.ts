import type { ReadableStreamDefaultReader } from "node:stream/web";
import { refusedFromSource } from "./off-limits";
import { commonDirOnDisk, gitCommand, gitExecutable, withoutFileMonitor } from "./git-process";

export interface RunResult {
  code: number;
  timeoutStage?: "process exit" | "output drain";
  stdout: string;
  stderr: string;
}

export interface RunOptions {
  cwd?: string;
  // On top of this process's own. Undefined takes one away.
  env?: Record<string, string | undefined>;
  stdin?: string;
  timeoutMs?: number;
  boundOutput?: true;
}

export interface Runner {
  run(argv: readonly string[], options?: RunOptions): RunResult;
}

export interface AsyncRunner {
  run(argv: readonly string[], options?: RunOptions): Promise<RunResult>;
}

const COMMAND_NOT_FOUND = 127;
// Somebody ended it with a signal. No command says this itself, so nobody takes it for an answer.
const KILLED = 137;
const TIMED_OUT = /^timed out after \d+ ms$/;

// What a runner reports as stderr when it killed a command at its limit.
export function timedOutAfter(ms: number | undefined): string {
  return `timed out after ${ms} ms`;
}

export function ranOutOfTime(result: RunResult): boolean {
  return TIMED_OUT.test(result.stderr);
}

// Somebody or its limit ended it, so it says nothing.
export const endedEarly = (result: RunResult): boolean => ranOutOfTime(result) || result.code === KILLED;

// Our machine-readable status queries, which get a time limit of their own.
function statusRead(argv: readonly string[]) {
  const [command, option] = gitCommand(argv);
  return command === "status" && option === "--porcelain";
}

const STATUS_TIMEOUT_MS = 10_000;

export const systemRunner: Runner = {
  run(argv, options = {}) {
    try {
      const known = commonDirOnDisk(argv, options) ?? refusedFromSource(argv, options, systemRunner);
      if (known) return known;
      options = withoutFileMonitor(argv, options);
      argv = gitExecutable(argv, options);
      if (statusRead(argv)) options = { ...options, timeoutMs: options.timeoutMs ?? STATUS_TIMEOUT_MS };
      const result = Bun.spawnSync([...argv], {
        cwd: options.cwd,
        env: { ...process.env, ...options.env },
        stdin: options.stdin === undefined ? "ignore" : Buffer.from(options.stdin),
        timeout: options.timeoutMs,
      });
      const stderr = result.exitedDueToTimeout ? timedOutAfter(options.timeoutMs) : result.stderr.toString();
      return { code: result.exitedDueToTimeout ? 124 : result.exitCode ?? KILLED, stdout: result.stdout.toString(), stderr };
    } catch (cause) {
      return failedToRun(cause);
    }
  },
};

function spawnPiped(argv: readonly string[], options: RunOptions, signal?: AbortSignal) {
  return Bun.spawn([...argv], {
    cwd: options.cwd,
    env: { ...process.env, ...options.env },
    stdin: options.stdin === undefined ? "ignore" : Buffer.from(options.stdin),
    stdout: "pipe",
    stderr: "pipe",
    signal,
  });
}

async function readOutput(stream: ReadableStreamDefaultReader<Uint8Array>) {
  const decoder = new TextDecoder();
  let text = "";
  for (;;) {
    const { done, value } = await stream.read();
    if (done) return text + decoder.decode();
    text += decoder.decode(value, { stream: true });
  }
}

async function boundedProcess(argv: readonly string[], options: RunOptions, limit: number): Promise<RunResult> {
  const start = performance.now();
  const child = spawnPiped(argv, options);
  const out = child.stdout.getReader(), err = child.stderr.getReader();
  let exited = false;
  const exit = child.exited.then(code => { exited = true; return code; });
  const deadline = Promise.withResolvers<RunResult>();
  const timer = setTimeout(() => {
    const stage = exited ? "output drain" : "process exit";
    deadline.resolve({ code: 124, stdout: "", stderr: timedOutAfter(limit), timeoutStage: stage });
  }, Math.max(0, limit - (performance.now() - start)));
  const complete = Promise.all([exit, readOutput(out), readOutput(err)])
    .then(([code, stdout, stderr]) => ({ code, stdout, stderr }));
  try {
    return await Promise.race([complete, deadline.promise]);
  } finally {
    clearTimeout(timer);
    if (!exited) child.kill("SIGKILL");
    void out.cancel().catch(() => {});
    void err.cancel().catch(() => {});
  }
}

export const systemAsyncRunner: AsyncRunner = {
  async run(argv, options = {}) {
    try {
      const known = commonDirOnDisk(argv, options) ?? refusedFromSource(argv, options, systemRunner);
      if (known) return known;
      options = withoutFileMonitor(argv, options);
      argv = gitExecutable(argv, options);
      if (statusRead(argv)) return await boundedProcess(argv, options, options.timeoutMs ?? STATUS_TIMEOUT_MS);
      if (options.boundOutput && options.timeoutMs) return await boundedProcess(argv, options, options.timeoutMs);
      // Bun's async child.killed reports any exit. Only our own deadline marks a timeout.
      const deadline = options.timeoutMs ? AbortSignal.timeout(options.timeoutMs) : undefined;
      const child = spawnPiped(argv, options, deadline);
      const [stdout, stderr, exit] = await Promise.all([
        child.stdout.text(),
        child.stderr.text(),
        child.exited.then((code) => ({ code, expired: deadline?.aborted })),
      ]);
      return { code: exit.code, stdout, stderr: exit.expired ? timedOutAfter(options.timeoutMs) : stderr };
    } catch (cause) {
      return failedToRun(cause);
    }
  },
};

// For a job in the background, where nobody would end a command that hangs. Whoever names a limit keeps it.
export const withTimeLimit = (runner: Runner, timeoutMs: number): Runner =>
  ({ run: (argv, options) => runner.run(argv, { ...options, timeoutMs: options?.timeoutMs ?? timeoutMs }) });

// At most so many commands at a time. Never rejects: one that throws becomes a 127 result, so one bad worktree can't sink a scan.
export function limited(runner: AsyncRunner, concurrency: number): AsyncRunner {
  let running = 0;
  const waiting: (() => void)[] = [];
  return {
    async run(argv, options) {
      if (running < concurrency) running++;
      else await new Promise<void>((resolve) => waiting.push(resolve));
      try {
        return await runner.run(argv, options);
      } catch (cause) {
        return failedToRun(cause);
      } finally {
        const next = waiting.shift();
        if (next) next();
        else running--;
      }
    },
  };
}

function failedToRun(cause: unknown): RunResult {
  return { code: COMMAND_NOT_FOUND, stdout: "", stderr: cause instanceof Error ? cause.message : String(cause) };
}
