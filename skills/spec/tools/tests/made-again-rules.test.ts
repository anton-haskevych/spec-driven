import { expect, test } from "bun:test";
import { isSomebodys, madeBy } from "../workspaces/made-again-rules";

test.each([
  ["node_modules", [], "installed"], ["cdk.out.standalone", [], "again"], ["backend.log", [], "again"], ["tsconfig.bun-check.tsbuildinfo", [], "again"],
  ["dist", ["package.json"], "built"], ["build", ["build.gradle.kts"], "built"], ["target", ["Cargo.toml"], "built"], ["logs", [], "built"],
  ["test-results", ["playwright.config.ts"], "again"],
  // The same names in a folder of notes, and names that real projects kept data under.
  ["dist", ["notes.md"], "unknown"], ["target", ["package.json"], "unknown"], ["out", ["package.json"], "unknown"], ["cdk.out.before-migration", [], "unknown"],
  [".env.local", ["package.json"], "unknown"], [".wrangler", ["wrangler.toml"], "unknown"], ["my_node_modules", [], "unknown"],
] as const)("%s beside %j: %s", (name, beside, made) => expect(madeBy(name, () => beside)).toBe(made));

test("what a person writes, exports or keeps is somebody's in the output of a build, and what the build made isn't", () => {
  expect([".git", ".env", ".env.production", "local.db", "Dev.SQLite", "export.csv", "notes.md", "dump.sql", "server.pem"].filter((name) => !isSomebodys(name))).toEqual([]);
  expect(["index.js", "db.js", "gitignore", "env.js", "stats.json", "main.js.LICENSE.txt", "3rdpartylicenses.txt"].filter(isSomebodys)).toEqual([]);
});
