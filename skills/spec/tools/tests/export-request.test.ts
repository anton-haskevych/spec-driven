import { expect, test } from "bun:test";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import { exportSpec, runExportRequest, runUnjoinRequest, snapshotChange, unjoinSpec } from "../runtime/codex/export-request";

test("only one local snapshot can be requested, without unjoin or caller approval", async () => {
  expect(exportSpec(["record", "export", "alpha"])).toBe("alpha");
  let reads = 0;
  const trap = async (): Promise<never> => { reads++; throw Error("unexpected selection"); };
  for (const argv of [[], ["record", "export"], ["record", "export", "../alpha"], ["record", "export", "alpha", "--unjoin"],
    ["record", "export", "alpha", "--owner", "other"], ["reply", "export", "yes"], ["record", "unjoin", "alpha"]]) {
    expect(exportSpec(argv)).toBeUndefined();
    expect((await runExportRequest(argv, { codex: { source: LOCAL_CODEX, request: trap }, claude: { run: trap } })).ok).toBeFalse();
  }
  expect(reads).toBe(0);
});

test("unjoin requires its own exact request and separate reply", async () => {
  expect(unjoinSpec(["record", "export", "alpha", "--unjoin"])).toBe("alpha");
  let reads = 0;
  const trap = async (): Promise<never> => { reads++; throw Error("unexpected selection"); };
  for (const argv of [["record", "export", "alpha"], ["reply", "export"], ["reply", "unjoin", "yes"],
    ["record", "export", "../alpha", "--unjoin"], ["record", "export", "alpha", "--unjoin", "--yes"]]) {
    expect(unjoinSpec(argv)).toBeUndefined();
    expect((await runUnjoinRequest(argv, { codex: { source: LOCAL_CODEX, request: trap }, claude: { run: trap } })).ok).toBeFalse();
  }
  expect(reads).toBe(0);
});

test("a snapshot preview quotes the full changed span and preserves empty lines", () => {
  expect(snapshotChange("phase.md", "old", "old")).toBeUndefined();
  expect(snapshotChange("phase.md", "heading\nold\ntail\n", "heading\nnew\n\ntail\n")).toBe(
    '"phase.md" from line 2\nCurrent lines ["old"]\nNew lines ["new",""]');
  expect(snapshotChange("x", "same", "same\n")).toContain('Current lines []\nNew lines [""]');
  expect(snapshotChange("x", "same\n", "same")).toContain('Current lines [""]\nNew lines []');
});
