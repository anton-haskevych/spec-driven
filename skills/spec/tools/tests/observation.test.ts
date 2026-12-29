import { expect, test } from "bun:test";
import { join } from "node:path";
import { importScanner } from "./real-git/scan";

test("plan and worker readers cannot reach placement or sender setup through helpers", () => {
  const tools = join(import.meta.dir, "..");
  const scanner = importScanner(tools);
  const entry = (name: string) => join(tools, name + ".ts");
  const effects = ["crew/launch-ports", "commands/crew/crew-launcher", "sync/start-sender"].map(entry);
  for (const reader of ["plan/read-plans", "commands/crew/preview-crew", "commands/crew/show-crew", "commands/crew/check-worker"])
    expect(scanner.reaches(entry(reader), effects), reader).toBeFalse();
  const launch = entry("commands/crew/launch-worker");
  expect(scanner.reaches(launch, [entry("crew/launch-ports")])).toBeTrue();
  expect(scanner.reaches(launch, [entry("commands/crew/tick-crew")])).toBeFalse();
});
