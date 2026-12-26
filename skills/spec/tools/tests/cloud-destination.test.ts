import { afterEach, expect, test } from "bun:test";
import { workerRow } from "../crew/actions/worker-row";
import { startOrTakeOver } from "../commands/crew/start-crew";
import { SETTINGS_FILE } from "../playbook/settings";
import { crewInHub, type CrewInHub } from "./crew-in-hub";

let fixture: CrewInHub | undefined;
afterEach(() => { fixture?.cleanup(); fixture = undefined; });

async function directedByCodex() {
  const f = fixture = await crewInHub();
  f.change({ overseer: "codex-director" });
  f.deps.env = { CODEX_THREAD_ID: "director", CODEX_HOME: f.root };
  return f;
}

test("without a cloud request a Codex session starts its local adapter", async () => {
  const f = await directedByCodex();
  expect(await f.launch("execute", "alpha", "1")).toContain("no Codex in this test");
  expect(f.workers()).toMatchObject([{ host: "codex", slot: 1 }]);
});

test("a positive Codex refill cannot replace existing limits, explicit Claude works from Codex", async () => {
  const f = await directedByCodex();
  f.tree.write(SETTINGS_FILE, "---\ncloud:\n  ready: setup.sh\n---\n");
  f.tree.write("setup.sh", "bun install\n");
  const request = (...args: string[]) => startOrTakeOver(f.root, ["--spec", "alpha", ...args], f.crews, f.deps);
  f.change({ cloudWorkers: 3 });
  const before = f.crews.store.read();
  expect(await request("--cloud-workers", "2", "--workers", "0")).toContain("Codex Cloud");
  expect(f.crews.store.read()).toEqual(before);
  expect(await request("--cloud-workers", "2", "--cloud-provider", "claude")).toContain("2 cloud workers");
  expect(await request("--workers", "2")).toContain("2 cloud workers");
  expect(await request("--cloud-workers", "0")).toContain("0 cloud workers");
});

test("a Claude overseer cannot enable Codex refills or specify an ambiguous destination", async () => {
  const f = fixture = await crewInHub();
  const before = f.crews.store.read();
  const start = (...args: string[]) => startOrTakeOver(f.root, ["--spec", "alpha", ...args], f.crews, f.deps);
  expect(await start("--cloud-workers", "1", "--cloud-provider", "codex")).toContain("Codex Cloud");
  for (const args of [["--cloud-provider", "claude"], ["--cloud", "--cloud-provider", "other"],
    ["--cloud", "--cloud-provider", "claude", "--cloud-provider=codex"]]) {
    expect(await f.launch("execute", "alpha", "1", ...args)).toContain("usage:");
    expect(await start("--cloud-workers", args.length === 2 ? "0" : "1", ...args.filter(a => a !== "--cloud"))).toContain("usage:");
  }
  expect(await f.launch("babysit", "alpha", "A", "--cloud", "--cloud-provider", "codex")).toContain("babysitter");
  expect(f.crews.store.read()).toEqual(before);
  expect(await f.launch("execute", "alpha", "1")).toContain("Launched:");
  expect(f.workers()).toMatchObject([{ host: "claude", slot: 1 }]);
});

test("a former overseer cannot change a pending move even with an unchanged worker snapshot", async () => {
  const f = fixture = await crewInHub();
  await f.tick();
  const source = f.workers()[0]!, by = f.runs()[0]!.overseer!;
  const row = workerRow(f.crews.store, by, source.id);
  const pending = { ...source, moveToCloud: { notes: ["legacy"] } };
  expect(row.save(source, pending)).toBeUndefined();
  f.change({ overseer: "new" });
  expect(row.save(pending, source)).toContain("took this crew over");
  expect(row.read()).toEqual(pending);
});
