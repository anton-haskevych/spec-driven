import { existsSync, readdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export const hubFolder = () => process.env.SPEC_HUB || join(homedir(), ".spec-driven");

// The first hub is hub.sqlite. A replacement gets the next number, and the highest number is the hub.
export function hubFile(folder: string, number: number): string {
  return join(folder, number === 1 ? "hub.sqlite" : `hub-${number}.sqlite`);
}

export function newestNumber(folder: string): number {
  const numbers = readdirSync(folder).map((name) => Number(/^hub-(\d+)\.sqlite$/.exec(name)?.[1] ?? 1));
  return Math.max(1, ...numbers);
}

export const wasReplaced = (folder: string, number: number) => existsSync(hubFile(folder, number + 1));
