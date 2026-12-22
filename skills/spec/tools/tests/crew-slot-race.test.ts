import { expect, test } from "bun:test";
import { readFileSync, realpathSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { readReservations } from "../crew/machine-participants";
import { reservationOf } from "../crew/reservations-document";
import { newRunFile } from "../crew/run-state";
import { OWN } from "./crew-tick-fast";
import { enrolled } from "./machine-fixture";
import { createTree } from "./tree";

const folder = (spec: string) => "ace".includes(spec) ? "first" : "second";

function arena() {
  const tree = createTree("slot-race-");
  const root = realpathSync(tree.root);
  const common = (spec: string) => join(root, folder(spec), ".git");
  for (const spec of "abcde") {
    tree.write(folder(spec) + "/.git/spec-board/crew/run-" + spec + ".md", newRunFile({
      runner: "anton", started: "now", overseer: folder(spec) === "first" ? OWN : "codex-controller", spec, caps: { workers: 3, babysitters: 1 },
    }));
  }
  enrolled(root, [common("a"), common("b")]);
  const starts = () => readFileSync(join(root, "starts"), "utf8").trim().split("\n");
  const ask = async (spec: string, id: number) => {
    const child = Bun.spawn([process.execPath, join(import.meta.dir, "slot-contender.ts"), root, folder(spec), spec, String(id)],
      { stderr: "pipe" });
    const error = await new Response(child.stderr).text();
    expect(await child.exited, error).toBe(0);
  };
  function release(spec: string) {
    const file = join(common(spec), "spec-board/crew/reservations.json");
    const workers = readReservations(common(spec))!;
    const i = workers.findIndex(w => reservationOf(w).target.spec === spec);
    if (i < 0) throw Error("No job to finish");
    workers.splice(i, 1);
    if (workers.length) writeFileSync(file, JSON.stringify({ schemaVersion: 1, workers }));
    else unlinkSync(file);
  }
  function interrupt(after: "offer" | "reservation") {
    const preload = tree.write("interrupt.ts", `
      import { mock } from "bun:test";
      const path = ${JSON.stringify(join(import.meta.dir, "../claims/atomic-file.ts"))};
      const original = { ...await import(path) };
      const stop = (saved, file) => {
        if (saved && file.endsWith("/${after === "offer" ? "slot-queue" : "reservations"}.json")) process.exit(42);
        return saved;
      };
      mock.module(path, () => ({ ...original,
        changeIfUnchanged: (file, before, next) => stop(original.changeIfUnchanged(file, before, next), file),
        acquireClaimLock(file, before) {
          const lock = original.acquireClaimLock(file, before);
          return lock && { ...lock, change: next => stop(lock.change(next), file) };
        } }));
    `);
    const child = Bun.spawnSync([process.execPath, "--preload", preload,
      join(import.meta.dir, "slot-contender.ts"), root, folder("a"), "a", "1"]);
    expect(child.exitCode, child.stderr.toString()).toBe(42);
  }
  const rows = () => [common("a"), common("b")].flatMap(path => readReservations(path)!.map(reservationOf));
  return { ask, starts, release, interrupt, rows, cleanup: tree.cleanup };
}

test("the empty crew gets the first opening even when a returning crew always requests first", async () => {
  const f = arena();
  try {
    let id = 0;
    for (const spec of "aabbcd") await f.ask(spec, ++id);
    for (const spec of "ebcda") await f.ask(spec, ++id);
    expect(f.starts()).toHaveLength(6);
    expect(f.rows().map(row => row.source.runtime).sort()).toEqual(["claude", "claude", "claude", "codex", "codex", "codex"]);
    for (const done of "abc") {
      f.release(done);
      for (const spec of "adcbe") await f.ask(spec, ++id);
    }
    expect(f.starts().slice(6).map(s => s[0])).toEqual(["e", "b", "c"]);
    f.release("a");
    f.release("b");
    await Promise.all([..."ebc"].map(spec => f.ask(spec, ++id)));
    await Promise.all([..."ad"].map(spec => f.ask(spec, ++id)));
    const starts = f.starts();
    expect(starts.slice(9).map(s => s[0]).sort()).toEqual(["a", "d"]);
    expect(new Set(starts).size).toBe(11);
  } finally { f.cleanup(); }
}, 30000);

test.each(["offer", "reservation"] as const)("a process exits immediately after writing the %s", async after => {
  const f = arena();
  try {
    f.interrupt(after);
    const interrupted = f.rows()[0];
    await f.ask("a", 2);
    for (const [id, spec] of [..."bbccdd"].entries()) await f.ask(spec, id + 3);
    expect(f.starts()).toHaveLength(after === "offer" ? 6 : 5);
    if (after === "offer") {
      expect(f.starts()[0]).toBe("a2");
    } else {
      expect(f.rows()).toContainEqual(interrupted!);
      expect(f.starts()).not.toContain("a1");
    }
    expect(f.rows()).toHaveLength(6);
  } finally { f.cleanup(); }
}, 15000);
