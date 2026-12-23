import { afterEach, expect, test } from "bun:test";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { launchWorker } from "../commands/crew/launch-worker";
import { withCrews } from "../commands/crew/open-crews";
import { placesInHub, tabsInHub } from "../commands/crew/phase-places";
import type { ProjectCrews } from "../crew/project-crews";
import { crewInHub, type CrewInHub } from "./crew-in-hub";
import { claudeRow, reservation } from "./move/old-crew-files";

let crew: CrewInHub | undefined;
afterEach(() => { crew?.cleanup(); crew = undefined; });

const OLD = "0ldc0de1-1234-4567-8912-123456789abc";

test("nobody new starts while a worker of the older version runs, and its end moves the crews for good", async () => {
  const f = crew = await crewInHub();
  const file = join(f.common, "spec-board/crew/reservations.json");
  mkdirSync(join(file, ".."), { recursive: true });
  const cwd = join(f.root, "elsewhere");
  writeFileSync(file, JSON.stringify({ schemaVersion: 1, workers: [claudeRow(reservation(f.common, { launchKey: "old", run: "run-beta.md", spec: "beta", id: "3", cwd, dispatchedAt: new Date(f.now()).toISOString() }), OLD)] }));
  const old = f.session(OLD, cwd, "beta execute 3");
  const told: string[] = [];
  const during = <T>(work: (crews: ProjectCrews) => T | Promise<T>) => withCrews(f.root, f.deps, "every clone", work, { folder: f.hub.root, tell: (line) => told.push(line) });
  const person = { ...f.deps, env: { CLAUDE_CODE_SESSION_ID: "mine" } };
  const waits = "1 worker of the older version still runs here: phase 3 of beta. New workers start when they are finished.";

  await during(async (crews) => {
    expect(await launchWorker(f.root, ["execute", "alpha", "1"], crews, f.deps)).toBe(`crew launch: ${waits}`);
    expect(await placesInHub(crews, f.root, person).enter({ spec: "alpha", phase: "1", session: "mine", cwd: f.lane })).toEqual({ ok: false, reason: waits });
    expect(await tabsInHub(crews, f.root, person).open("alpha", "1")).toEqual({ ok: false, reason: waits });
  });
  expect([f.workers(), told, existsSync(file)]).toEqual([[], [], true]);

  old.close();
  f.later();
  expect(await during((crews) => launchWorker(f.root, ["execute", "alpha", "1"], crews, f.deps))).toContain("Launched: background");
  expect(told).toEqual(["Moved to the hub. Restart the other open sessions."]);
  expect(f.workers()).toMatchObject([{ id: "old", state: "ended" }, { target: "1", state: "started" }]);
  expect(existsSync(file)).toBeFalse();

  expect(await during((crews) => crews.heldUp)).toBeUndefined();
  expect(told).toHaveLength(1);
});
