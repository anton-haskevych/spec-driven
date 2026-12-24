import { expect, test } from "bun:test";
import { isSomebodys, madeBy } from "../workspaces/made-again-rules";

test.each([
  ["node_modules", [], "again"], ["cdk.out.standalone", [], "again"], ["turbo-build.log", [], "again"], ["tsconfig.bun-check.tsbuildinfo", [], "again"],
  ["dist", ["package.json"], "built"], ["build", ["build.gradle.kts"], "built"], ["target", ["Cargo.toml"], "built"],
  // The same names in a folder of notes, and names that real projects kept data under.
  ["dist", ["notes.md"], "unknown"], ["target", ["package.json"], "unknown"], ["out", ["package.json"], "unknown"], ["logs", ["package.json"], "unknown"],
  ["backend.log", ["package.json"], "unknown"], [".env.local", ["package.json"], "unknown"], [".wrangler", ["wrangler.toml"], "unknown"], ["my_node_modules", [], "unknown"],
] as const)("%s beside %j: %s", (name, beside, made) => expect(madeBy(name, () => beside)).toBe(made));

test("a repository, settings and databases in the output of a build are somebody's", () => {
  expect([".git", ".env", ".env.production", "local.db", "Dev.SQLite", "a.sqlite3"].filter((name) => !isSomebodys(name))).toEqual([]);
  expect(["index.js", "db.js", "gitignore", "V1__schema.sql", "env.js"].filter(isSomebodys)).toEqual([]);
});
