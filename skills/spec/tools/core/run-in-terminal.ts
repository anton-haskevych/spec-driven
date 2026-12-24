// Runs a program that wants a terminal and stays open after it said what somebody waits for.

export interface TerminalOptions {
  cwd?: string;
  // On top of this process's own. Undefined takes one away.
  env?: Record<string, string | undefined>;
  timeoutMs: number;
  // Asked with everything it printed so far, which can end in the middle of a word.
  isEnough(text: string): boolean;
}

export interface TerminalResult {
  // As a person would read it.
  text: string;
  // "enough" and "too long": it was ended from here.
  end: "enough" | "too long" | { exit: number };
}

export interface TerminalRunner { run(argv: readonly string[], options: TerminalOptions): Promise<TerminalResult> }

// Wide, so that no line is broken.
const SIZE = { cols: 200, rows: 50 };
const LETS_GO_MS = 3_000;
const LAST_WORDS_MS = 200;

const plain = (output: string) => Bun.stripANSI(output).replace(/\r+\n/g, "\n");

export const systemTerminal: TerminalRunner = {
  async run(argv, { cwd, env, timeoutMs, isEnough }) {
    const decoder = new TextDecoder(), said = Promise.withResolvers<"enough">(), closed = Promise.withResolvers<void>();
    let output = "";
    const child = Bun.spawn([...argv], { cwd, env: { ...process.env, ...env }, terminal: {
      ...SIZE,
      data(_, bytes) {
        output += decoder.decode(bytes, { stream: true });
        if (isEnough(plain(output))) said.resolve("enough");
      },
      exit: () => closed.resolve(),
    } });
    const timer = Promise.withResolvers<"too long">(), limit = setTimeout(() => timer.resolve("too long"), timeoutMs);
    try {
      const end = await Promise.race([said.promise, timer.promise, child.exited.then((exit) => ({ exit }))]);
      if (typeof end === "string") await endOf(child);
      else await Promise.race([closed.promise, Bun.sleep(LAST_WORDS_MS)]);
      const text = plain(output);
      return { text, end: isEnough(text) ? "enough" : end };
    } finally {
      clearTimeout(limit);
      child.terminal?.close();
    }
  },
};

async function endOf(child: Bun.Subprocess): Promise<void> {
  child.kill("SIGTERM");
  const force = setTimeout(() => child.kill("SIGKILL"), LETS_GO_MS);
  await child.exited;
  clearTimeout(force);
}
