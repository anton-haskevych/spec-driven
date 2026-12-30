import { Lang, parse } from "@ast-grep/napi";
import { expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import exceptions from "../../../../lint/exceptions.json";
import { ADAPTERS, wayOf } from "../../../../lint/one-way-out";
import { CREW_ACTIONS } from "../crew/crew-actions";
import { COMMANDS } from "../dispatch";
import type { Exceptions } from "./lint-config";
import { shipped, shippedAt, tools } from "./module-graph";
import { runtimeImports } from "./real-git/scan";

const { counts, commands, waitFirst }: Exceptions = exceptions;

// The modules a command reads and saves in the hub with. They load code that goes out, for whoever asks origin on purpose, and
// the lint rule catches those calls by name. So a path through one of them says nothing.
const DOORS = new Set(["core/run.ts", "sync/write-ports.ts", "sync/shared.ts", "plan/read-plans.ts", "plan/phase-writer.ts", "record/read.ts",
  "board/load.ts", "sessions/facts.ts", "crew/cloud-sight.ts"]);

function writesRemoteWords(path: string): boolean {
  const source = readFileSync(join(tools, path), "utf8");
  if (!/"(push|fetch|pull|clone|ls-remote|gh)"/.test(source)) return false;
  return parse(Lang.TypeScript, source).root().findAll({ rule: { kind: "array" } })
    .some((list) => wayOf(list.children().filter((word) => word.isNamed()).map((word) => word.kind() === "string" ? word.text().slice(1, -1) : ""), false) === "remote");
}

const goesOut = new Set(shipped.map((file) => relative(tools, file)).filter((path) => counts[path]?.remote || (ADAPTERS.test(path) && writesRemoteWords(path))));

const read = new Map<string, string[]>();
function importsOf(path: string): string[] {
  const known = read.get(path) ?? runtimeImports(join(tools, path)).filter((name) => name.startsWith("."))
    .map((name) => relative(tools, Bun.resolveSync(name, dirname(join(tools, path)))));
  read.set(path, known);
  return known;
}

// The shortest way from a command to the remote that passes no door.
function wayOut(command: string, imports = importsOf): string[] | undefined {
  const from = new Map<string, string | undefined>([[command, undefined]]);
  for (const path of from.keys()) {
    if (goesOut.has(path)) {
      const way: string[] = [];
      for (let step: string | undefined = path; step; step = from.get(step)) way.unshift(step);
      return way;
    }
    for (const next of imports(path)) if (!DOORS.has(next) && !from.has(next)) from.set(next, path);
  }
}

const LISTED = new Set(commands);

test("a command reaches GitHub through its helpers only when it is on the list", () => {
  const ways = new Map(shippedAt(/^commands\//).map((file) => relative(tools, file)).map((path) => [path, wayOut(path)]));
  const unlisted = [...ways].flatMap(([path, way]) => way && !LISTED.has(path) ? way.join(" → ") : []);
  expect(unlisted, "These wait for GitHub through a helper. Read from the hub with readPlansAt or readShared and save through recordPortsOf. "
    + 'Last resort: "commands" in lint/exceptions.json').toEqual([]);
  expect(commands.filter((path) => !ways.get(path)), 'These no longer do. Take them off "commands" in lint/exceptions.json').toEqual([]);
});

test("a new command is seen through its helpers, and one that keeps to the hub isn't", () => {
  const command = (...imports: string[]) => wayOut("commands/new.ts", (path) => path === "commands/new.ts" ? imports : importsOf(path));
  expect(command("core/land-spec-field.ts")?.slice(0, 3)).toEqual(["commands/new.ts", "core/land-spec-field.ts", "core/land-on-main.ts"]);
  expect(command("sync/bring-up-to-date.ts")).toBeDefined();
  expect(command("core/remote-push.ts")).toBeDefined();
  expect(command("plan/read-plans.ts", "sync/shared.ts", "sync/write-ports.ts", "board/load.ts", "core/local-git.ts", "core/run.ts")).toBeUndefined();
});

// Every first word that an action can have, and the flags that decide.
const WORDS = [...Object.keys(CREW_ACTIONS), "take", "list", "open", "merge", "hold", "status", "log", "rerun", "show", "apply", "revise", "tick", "export", "--push", "--json", "--unjoin", "--tidy"];

test("the commands that wait for GitHub before they answer are the listed ones", () => {
  const waits = Object.entries(COMMANDS).flatMap(([name, { needs }]) => typeof needs === "string" ? (needs === "fresh" ? [name] : [])
    : [...new Set(WORDS)].filter((word) => needs([word], {}) === "fresh").map((word) => `${name} ${word}`));
  expect(waits.sort(), 'Whoever only shows or saves needs "hub". "waitFirst" in lint/exceptions.json names the others').toEqual(waitFirst);
});

// What may stay live. Everything else reads and saves in the hub.
const APPROVED = new Set(["claim", "start", "merge", "release", "push", "publication", "card", "sync", "program"]);

test("every exception names a file that is there, says why and is of an approved kind", () => {
  const listed = Object.entries(counts);
  expect(listed.filter(([path]) => !existsSync(join(tools, path)) || ADAPTERS.test(path)).map(([path]) => path), "Gone, or free anyway. Take them off").toEqual([]);
  expect(listed.filter(([, { kind, why }]) => !why.trim() || !APPROVED.has(kind)).map(([path]) => path)).toEqual([]);
});
