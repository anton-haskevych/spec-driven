import { expect, test } from "bun:test";
import { cloudPorts } from "../commands/crew/cloud-ports";
import { workerWorld } from "../commands/crew/worker-observation";
import { workerPorts } from "../crew/worker-ports";
import { bookkeeping } from "../hub/change";
import { storeCloudTips } from "../sync/cloud-tips";
import { inCloud } from "./cloud-in-hub";
import { valueOf } from "./hub-fixture";

const healthy = ["c3", "d3", "e3", "f3", "g3"];
const partial = ["c3", "bad", undefined];

test.each([
  { names: ["one", "two", "three", "four", "five"], tips: healthy, complete: true },
  { names: ["one", "two", "gone", "unknown"], tips: partial, complete: false },
])("one project scan supplies first parents for $tips", async ({ names, tips, complete }) => {
  const f = await inCloud();
  try {
    const { crews, deps } = f, { id: run, overseer: by } = f.runs()[0]!;
    const workers = names.map(id => ({ ...f.row(), id, cloud: { branch: id, base: "base" } }));
    const lease = valueOf(bookkeeping.takeLease(crews.hub, "sync", "test", f.now(), 1000))!;
    valueOf(storeCloudTips(crews.hub, crews.project, tips.map((tip, i) => ({ branch: workers[i]!.id, tip })), f.now(), lease));
    const fetched: string[] = [], logs: string[] = [], local = new Set(["base"]);
    const ok = (stdout = "") => ({ code: 0, stdout, stderr: "" });
    deps.asyncRunner = { async run(args, opts) {
      expect(args[1]).toBe("fetch");
      fetched.push(opts!.stdin!.trim());
      if (opts!.stdin!.includes("bad")) return { code: 1, stdout: "", stderr: "unavailable" };
      for (const id of opts!.stdin!.trim().split("\n")) local.add(id);
      return ok();
    } };
    const git = deps.runner.run;
    deps.runner.run = (args, opts) => {
      if (args[1] === "ls-remote") throw Error("redundant listing");
      if (args[1] === "cat-file") return ok(opts!.stdin!.trim().split("\n").map(id => id + (local.has(id) ? " commit 10" : " missing")).join("\n"));
      if (args[1] !== "log") return git(args, opts);
      expect(args).toContain("--first-parent");
      logs.push(args.at(-2)!);
      if (args.at(-2) !== "base..c3") return ok("\x1e" + args.at(-2)!.split("..")[1] + "\x1ftask\x1f\x1fSpec-Task: 1.1");
      return ok("\x1ec1\x1ftask\x1f\x1fSpec-Task: 1.1\x1ec2\x1fask\x1fWhy?\x1fSpec-State: parked\x1ec3\x1fack\x1f\x1fSpec-Ack: 1");
    };
    const ports = cloudPorts({ crews, deps, run, by: by! }, { ...workerPorts(workerWorld(crews, deps)), me: by! });
    const seen = await ports.readBranches(workers);
    expect(seen.get("one")).toMatchObject({ ok: true, value: { tip: "c3", commits: [
      { sha: "c1", notes: [{ value: "1.1" }] }, { sha: "c2", body: "Why?", notes: [{ value: "parked" }] }, { sha: "c3", notes: [{ value: "1" }] },
    ] } });
    if (complete) {
      expect([...seen.values()].map(result => result.ok && result.value.tip)).toEqual(healthy);
      expect(await ports.readBranches(workers)).toEqual(seen);
      expect(fetched).toEqual([healthy.join("\n")]);
      expect(logs).toEqual(healthy.map(tip => "base.." + tip));
      return;
    }
    expect(seen.get("two")?.ok).toBeFalse();
    expect(seen.get("gone")).toEqual({ ok: true, value: { commits: [] } });
    expect(seen.get("unknown")?.ok).toBeFalse();
    expect((await ports.readBranches(workers.slice(0, 1))).get("one")).toEqual(seen.get("one"));
    expect(fetched).toEqual(["c3\nbad", "c3", "bad"]);
    expect(logs).toEqual(["base..c3"]);
  } finally { f.cleanup(); }
});
