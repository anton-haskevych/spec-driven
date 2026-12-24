import { expect, test } from "bun:test";
import { secretsAdded } from "../sync/added-lines";

const KEY = ["AK", "IA", "Q3EGRZ7LMNOPWXYZ"].join(""), PEM = ["-----BEGIN PRIV", "ATE KEY-----"].join(""), BODY = "aB3dE5gH7jK9mN2pQ4sT6vW8xY1z".repeat(3);
const OLD = "1".repeat(40), NEW = "2".repeat(40);

// What Git prints for one file.
const file = (path: string, added: string[], status = "M") =>
  [[`:100644 100644 ${OLD} ${NEW} ${status}\t${path}`], [`diff --git a/${path} b/${path}`, `index ${OLD}..${NEW} 100644`, `--- a/${path}`, `+++ b/${path}`, "@@ -1 +1 @@", ...added.map((line) => `+${line}`)]] as const;
const patchOf = (...files: ReturnType<typeof file>[]) => [...files.flatMap(([raw]) => raw), "", ...files.flatMap(([, lines]) => lines)].join("\n");
const found = (patch: string, blob = "", isCommitted = false) => secretsAdded(patch, { blob: (id) => id === NEW ? blob : undefined, isCommitted }).map(({ path, kind, why }) => [path, kind ?? why]);

test("a file that Git has already is checked like a new one: by its name, its lines and the key around a changed body", () => {
  expect(found(patchOf(file(".env", ["PORT=1"]), file("a.ts", [KEY]), file("b.ts", ["fine"])))).toEqual([[".env", "looks like a secret by its name"], ["a.ts", "an AWS key"]]);
  expect(found(patchOf(file("deploy.txt", [BODY])), `${PEM}\n${BODY}\n`)).toEqual([["deploy.txt", "a private key"]]);
  expect(found(patchOf(file("hashes.txt", [BODY])), `${BODY}\n`)).toEqual([]);
  expect(found(patchOf(file(".env", [], "D")))).toEqual([]);
});

test("a line that looks like the header of another file doesn't take the blame away", () => {
  expect(found(patchOf(file("k.txt", ['++ "b/f"', "++ b/f", KEY]), file("f", ["fine"])))).toEqual([["k.txt", "an AWS key"]]);
});

test("a password without a known format is only guessed at before somebody commits it", () => {
  const changed = patchOf(file("config/application-prod.yml", ["password: abc"]));
  expect(found(changed)).toEqual([["config/application-prod.yml", "a password"]]);
  expect(found(changed, "", true)).toEqual([]);
});

test("a key in the name of a file or a folder is found, in a commit as well", () => {
  expect(found(patchOf(file(`${KEY}/notes.md`, ["fine"])), "", true)).toEqual([[`${KEY}/notes.md`, "an AWS key"]]);
});

test("what isn't plain text is held, and a picture only passes when it is in a commit", () => {
  const changed = patchOf(file("logo.png", ["\0\uFFFD"])), png = "\uFFFDPNG\r\n\u001a\n\0";
  expect([found(changed, png, true), found(changed, png), found(changed, "SQLite format 3\0", true)].map(([each]) => each?.[0])).toEqual([undefined, "logo.png", "logo.png"]);
  expect(found(patchOf(file("logo.png", ["\0\uFFFD", KEY])), png, true)).toEqual([["logo.png", "an AWS key"]]);
});
