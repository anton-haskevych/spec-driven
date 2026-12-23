import { existsSync, readdirSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";

// A process that a test started without SPEC_HUB still has bun's NODE_ENV. It must not write the hub of whoever runs the tests.
export const hubFolder = () => process.env.SPEC_HUB || join(process.env.NODE_ENV === "test" ? tmpdir() : homedir(), ".spec-driven");

// The first hub is hub.sqlite. A replacement gets the next number, and the highest number is the hub.
export function hubFile(folder: string, number: number): string {
  return join(folder, number === 1 ? "hub.sqlite" : `hub-${number}.sqlite`);
}

export function newestNumber(folder: string): number {
  const numbers = readdirSync(folder).map((name) => Number(/^hub-(\d+)\.sqlite$/.exec(name)?.[1] ?? 1));
  return Math.max(1, ...numbers);
}

export const wasReplaced = (folder: string, number: number) => existsSync(hubFile(folder, number + 1));
