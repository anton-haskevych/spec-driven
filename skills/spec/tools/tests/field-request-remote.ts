import { expect } from "bun:test";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Runner } from "../core/run";
import type { TestRepo } from "./git-repo";
import { fieldFixture } from "./field-request-fixture";

const request = { action: "field", intent: { spec: "alpha", key: "owner", value: "Alex" } } as const;
const sync = { action: "sync" } as const;

export function fieldRequestChecks(repo: TestRepo, runner: Runner, mode: Parameters<typeof fieldFixture>[2]) {
  return fieldFixture(repo, runner, mode, async f => {
    const { tip, remote, invoke, own, path, session, read, queue } = f;
    const before = tip();
    const sends = () => existsSync(f.count) ? readFileSync(f.count, "utf8").trim().split("\n").length : 0;
    if (mode === "standalone") {
      f.set("initial");
      expect(await invoke(request)).toMatchObject({ ok: false, reason: expect.stringContaining("Reconnect") });
      f.set("ready");
      expect((await invoke(request, "owner alpha Other")).ok).toBeFalse();
      expect(queue()).toBeEmpty();
    }
    const queued = mode === "offline" || mode === "lost";
    if (queued) f.set(mode);
    const result = await invoke(request);
    if (!result.ok) throw Error(result.reason);
    if (!queued) {
      expect(result).toMatchObject({ value: { kind: "landed" }, attemptedBy: { ref: own } });
      if (mode === "registered") {
        expect(result).not.toHaveProperty("ended");
        expect(read().doc(session)).toMatchObject({ ref: own, spec: "alpha", mode: "execute" });
        expect(sends()).toBe(1);
      } else {
        expect(result).toMatchObject({ ended: tip() });
        expect(read().version(session)).toBeUndefined();
        expect(sends()).toBe(2);
      }
    } else {
      expect(result).toMatchObject({ value: { kind: "queued", pending: 1 }, attemptedBy: { ref: own } });
      const [pending] = queue();
      if (!pending?.attempt) throw Error("no attempt");
      expect(pending).toMatchObject({ actor: { ref: own }, command: "field", args: { ...request.intent, expected: null } });
      expect(sends()).toBe(1);
      const file = join(f.dir, pending.n + ".json");
      const original = readFileSync(file, "utf8");
      if (mode === "offline") {
        expect(tip()).toBe(before);
        await f.advance();
        writeFileSync(file, original.replace("Alex", "Wrong"));
        expect((await invoke(sync)).ok).toBeFalse();
        writeFileSync(file, original);
      } else expect(tip()).toBe(pending.attempt.commit);
      expect(sends()).toBe(1);
      const synced = await invoke(sync);
      if (!synced.ok) throw Error(synced.reason);
      expect(synced).toMatchObject({ value: { kind: "synced", pending: 0 }, attemptedBy: { ref: own } });
      if (mode === "lost") {
        expect(synced).toMatchObject({ ended: tip() });
        expect(remote("rev-parse", tip() + "^")).toBe(pending.attempt.commit);
      } else expect(read().doc(path)).toMatchObject({ status: "paused" });
      expect(sends()).toBe(2);
      expect(read().version(session)).toBeUndefined();
    }
    expect(queue()).toBeEmpty();
    const after = tip();
    expect(read().doc(path)).toMatchObject({ owner: "Alex" });
    expect((await invoke()).ok).toBeFalse();
    expect(tip()).toBe(after);
  });
}
