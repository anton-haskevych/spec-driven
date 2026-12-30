import { crewInHub } from "./crew-in-hub";
import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { scanListedWorkspaces } from "../workspaces/scan";
import { valueOf } from "./hub-fixture";
import { connectedOrigin, refillWorld } from "./refill-world";

type World = Awaited<ReturnType<typeof refillWorld>>;

async function timeout(f: World) {
  const trees = ["1", "2"].map(id => ({ path: f.root + "/" + id, branch: "feat/alpha-pr-l" + id, head: "main",
    isMain: false, prunable: false, detached: false, locked: false }));
  const scan = await scanListedWorkspaces({ async run(args, opts) {
    if (args.includes("status") && opts?.cwd === trees[0]!.path)
      return { code: 124, stdout: "", stderr: "timed out after 10 ms" };
    return { code: 0, stdout: args.includes("merge-base") ? "main" : "", stderr: "" };
  } }, "main", new Set(), trees, { names: ["alpha"], known: new Map() });
  return { ...f.lanes(), incomplete: valueOf(scan).incomplete };
}

function unreadableLane(f: World) {
  const { run } = f.deps.runner;
  const status = { code: 1, stdout: "", stderr: "unreadable index" };
  f.deps.runner.run = (args, opts) => args.includes("status") && opts?.cwd === f.root + "/1" ? status : run(args, opts);
  return (stdout: string) => Object.assign(status, { code: 0, stdout, stderr: "" });
}

test("a timed out lane waits through a host outage and unreadable edits while its peer starts once", async () => {
  const f = await refillWorld(2);
  try {
    connectedOrigin(f);
    const edit = f.tree.write("1/work.ts", "preserve me");
    await f.start("--cloud", "--cloud-provider", "codex", "--workers", "1");
    const partial = await timeout(f);
    f.controls.observe = async () => ({ ok: true, value: partial });
    await f.dispatch();
    expect(f.workers()).toMatchObject([
      { target: "1", state: "withdrawn", leftWhy: expect.stringContaining("timed out") },
      { target: "2", state: "started" },
    ]);
    const codex = f.deps.hosts["codex-cloud"];
    f.deps.hosts["codex-cloud"] = { ...codex, unavailable: "offline" };
    await f.dispatch();
    expect(f.workers()).toHaveLength(2);
    f.deps.hosts["codex-cloud"] = codex;
    f.controls.observe = async () => ({ ok: true, value: f.lanes() });
    const readable = unreadableLane(f);
    await f.dispatch();
    expect(f.workers().at(-1)?.leftWhy).toContain("unreadable index");
    readable(" M work.ts\0");
    await f.dispatch();
    expect(f.workers().at(-1)?.leftWhy).toContain("work.ts");
    expect(readFileSync(edit, "utf8")).toBe("preserve me");
    expect(f.calls).toEqual(["codex-cloud" + f.root]);
    readable("");
    await f.dispatch();
    await f.dispatch();
    expect(f.workers().filter(w => w.state === "started").map(w => w.target)).toEqual(["2", "1"]);
    expect(f.calls).toEqual(Array(2).fill("codex-cloud" + f.root));
  } finally { f.cleanup(); }
});

test("losing the host after issue retains the original assignment through a failed lookup", async () => {
  const f = await crewInHub();
  try {
    const host = f.deps.hosts.claude;
    let issued = 0;
    f.deps.hosts.claude = { ...host, async start({ title, cwd }, gate) {
      await gate({ title, cwd }, () => { issued++; });
      throw Error("connection closed");
    }, async find() { throw Error("lookup unavailable"); } };
    expect(await f.launch("execute", "alpha", "1")).toContain("connection closed");
    const [assigned] = f.workers();
    expect(assigned?.state).toBe("uncertain");
    f.later();
    await f.pass();
    expect(f.workers()).toEqual([assigned!]);
    expect(issued).toBe(1);
  } finally { f.cleanup(); }
});

test("a document start queued during placement holds dispatch until settled", async () => {
  const f = await crewInHub();
  try {
    const { project } = f.crews;
    const { place } = f.deps;
    f.deps.place = async (...args) => {
      f.deps.place = place!;
      f.hub.raw(db => db.run("INSERT INTO document_starts(id,project,spec,saves,request) VALUES ('s',?,'alpha','[]','{}')", [project]));
      return place!(...args);
    };
    await f.pass();
    expect(f.workers()).toMatchObject([{ state: "withdrawn" }]);
    f.hub.raw(db => db.run("UPDATE document_starts SET result='settled' WHERE id='s'"));
    await f.pass();
    expect(f.workers().filter(w => w.state === "started").map(w => w.title)).toEqual(["alpha execute 1"]);
  } finally { f.cleanup(); }
});
