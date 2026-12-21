import { expect, test } from "bun:test";
import { join } from "node:path";
import { monitorBatch } from "../commands/crew/monitor-batch";

test("siblings compare one advertisement independently and a new sweep reads again", async () => {
  const read = join(import.meta.dir, "../commands/crew/monitor-batch.ts");
  const board = join(import.meta.dir, "../crew/wait-board.ts");
  const start = async (ipc: ReturnType<typeof monitorBatch>, spec: string, config = "one") => {
    const child = Bun.spawn([process.execPath, "-e", `
      import { sharedRead } from ${JSON.stringify(read)};
      import { originSample } from ${JSON.stringify(board)};
      let reads = 0;
      const result = await sharedRead("origin:" + process.argv[2], () => {
        reads++;
        return "a".repeat(40) + "\\trefs/spec-claims/alpha/1";
      });
      const {claims} = originSample(result, new Set([process.argv[1]]));
      console.log(JSON.stringify({reads, claims: [...claims.keys()]}));
      process.disconnect();
    `, spec, config], { ipc, stdout: "pipe", stderr: "pipe", detached: true, stdin: "ignore" });
    const [code, output, error] = await Promise.all([child.exited, new Response(child.stdout).text(), new Response(child.stderr).text()]);
    expect(code, error).toBe(0);
    return JSON.parse(output);
  };
  const batch = monitorBatch();
  const [a, b, other] = await Promise.all([start(batch, "alpha"), start(batch, "beta"), start(batch, "alpha", "other")]);
  expect(a.reads + b.reads).toBe(1);
  expect(a.claims).toEqual(["alpha 1 remote ownership"]);
  expect(b.claims).toEqual([]);
  expect(other.reads).toBe(1);
  expect((await start(monitorBatch(), "alpha")).reads).toBe(1);
});
