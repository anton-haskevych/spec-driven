import { expect, test } from "bun:test";
import { afterChange } from "../core/command-change";
import { upkeepSoon } from "../plan/upkeep-soon";
import { writeRecord } from "../record/write";
import { fakeRecord } from "./fake-record";
import { withSettings } from "./tree";
import { stubRunner } from "./stub-runner";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { hubFolder } from "./hub-fixture";

test("a refusal or preview cannot start upkeep, a landed change can", async () => {
  const port = fakeRecord();
  let started = 0;
  const start = () => { started++; };
  const save = () => writeRecord(port, () => ({ ops: [{ op: "replace", path: "some.json", doc: { status: "open" } }] }),
    { validate: () => [] });
  await afterChange(async () => "preview", start);
  port.nextPush = "turned down";
  await afterChange(save, start);
  expect(started).toBe(0);
  await afterChange(save, start);
  await afterChange(save, start);
  expect(started).toBe(1);
});

test("one launch per project per hour, including after a crashed launch", () => {
  using home = hubFolder();
  const hub = home.open();
  const launches: string[] = [];
  const attempt = (project: string, now: number, runner = stubRunner([])) =>
    upkeepSoon(hub, project, home.root, now, () => { launches.push(project); }, runner);
  attempt("off", 1);
  mkdirSync(join(home.root, "docs/specs/_playbook"), { recursive: true });
  withSettings({ write: (path, text) => writeFileSync(join(home.root, path), text) });
  attempt("source", 1, stubRunner([[["git", "remote", "-v"], { stdout: "origin\thttps://example.org/project (fetch)" }]]));
  attempt("a", 1);
  attempt("a", 2);
  attempt("b", 2);
  attempt("a", 3600001);
  expect(launches).toEqual(["a", "b", "a"]);
});
