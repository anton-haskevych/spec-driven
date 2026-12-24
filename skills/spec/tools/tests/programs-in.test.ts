import { expect, test } from "bun:test";
import type { RunResult } from "../core/run";
import { programsIn } from "../workspaces/programs-in";

const own = `p${process.pid}\ncbun\nfcwd\nn/elsewhere\n`;
const asked = (lsof: string, ps: Partial<RunResult> = {}) => programsIn("/trees/pr-a",
  { run: (argv) => ({ code: 0, stderr: "", stdout: argv[0] === "lsof" ? lsof : `${process.pid} bun test\n`, ...(argv[0] === "ps" && ps) }) });

// Linux reads /proc instead.
test.skipIf(process.platform === "linux")("a program that works in the folder or was started from it, and none next door", () => {
  expect(asked(`${own}p7\ncnode\nfcwd\nn/trees/pr-a/api\np8\ncesbuild\nfcwd\nn/\nftxt\nn/trees/pr-a/node_modules/esbuild\np9\nczsh\nfcwd\nn/trees/pr-ab\n`)).toEqual({ ok: true, value: ["esbuild", "node"] });
  // An answer that leaves out the one who asks leaves out others too.
  expect(asked("p7\ncnode\nfcwd\nn/\n")).toMatchObject({ ok: false });
});

test("one that was given a path in it, wherever it runs, and no answer is never nobody", () => {
  const command = (text: string) => asked(own, { stdout: `  12 ${text}\n` });
  expect(command("/usr/bin/node /trees/pr-a/server.js --port 1")).toEqual({ ok: true, value: ["node"] });
  expect(command("vim /trees/pr-ab/notes.md /trees/pr-a.md")).toEqual({ ok: true, value: [] });
  expect(asked(own, { code: 1 })).toMatchObject({ ok: false });
});
