import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { contributorChecks, runtime, runtimeSource } from "./contributor-checks";

const file = "skills/spec/tools/core/run.ts";

test("only an async child with a piped stream can drop the Response wrapper", () => {
  expect(contributorChecks(file, `
    const child = Bun.spawn(argv, {stdout: "pipe", stderr: "inherit"});
    const text = new Response(child.stdout).text();
    function other(child: { stdout: Uint8Array }) { return new Response(child.stdout).text() }
    function sync() {
      const child = Bun.spawnSync(argv, {stdout: "pipe"});
      return new Response(child.stdout).text();
    }
    new Response(child.stderr).text();
    new Response(child.stdout, {headers}).text();
  `)).toEqual([file + ":3 Use child.stdout.text()"]);
});

test("only UTF-8 comparisons against the same string test Unicode well-formedness", () => {
  expect(contributorChecks(file, `function valid(text: string, other: string, bytes: Uint8Array) {
    Buffer.from(text).toString() !== text;
    Buffer.from(text, 'utf8').toString("utf8") === text;
    Buffer.from(text).toString() === other;
    Buffer.from(text).toString("base64") === text;
    Buffer.from(bytes).toString() === bytes;
  }
  for (const {value} of drafts) {
    if (!ready || typeof value !== "string" || !value.trim() || Buffer.from(value).toString() !== value) return;
  }`)).toEqual([file + ":2 Use !text.isWellFormed()", file + ":3 Use text.isWellFormed()", file + ":9 Use !value.isWellFormed()"]);
});

test("only complete duplicate JSON helpers have the shared contract", () => {
  expect(contributorChecks(file, `
    function decode(s: string) { try { return JSON.parse(s) } catch { return undefined } }
    function object(x: unknown) { return typeof x === 'object' && x !== null && !Array.isArray(x) }
    function nullable(s: string) { try { return JSON.parse(s) } catch { return null } }
    function logs(s: string) { try { return JSON.parse(s) } catch { warn(); return undefined } }
    function arrays(x: unknown) { return typeof x === "object" && x !== null }
  `)).toEqual([file + ":2 Use parseJson from core/json", file + ":3 Use isRecord from core/frontmatter"]);
});

test("only adjacent, unqualified checkout reads on one Git instance can be combined", () => {
  const top = 'const root = git.out(["rev-parse", "--show-toplevel"]);';
  const common = 'const common = gitCommonDir(git);';
  const reads = (body: string) => contributorChecks(file, 'import {gitCommonDir} from "../core/git";\n' + body);
  for (const pair of [top + common, common + top])
    expect(reads(pair)).toEqual([file + ":2 Use checkoutPaths(git) from core/git"]);
  expect(reads(top + "if (!root.ok) return;" + common)).toEqual([]);
  expect(reads(top + "const other = gitCommonDir(main);")).toEqual([]);
  expect(reads(top.replace("]);", "], {timeoutMs: 10});") + common)).toEqual([]);
});

test("plugin runtime sources follow the contributor checks even without editor hooks", () => {
  const root = join(import.meta.dir, "../../../..");
  const paths = runtime.scanSync({ cwd: root });
  const findings = [...paths].filter(runtimeSource)
    .flatMap(path => contributorChecks(path, readFileSync(join(root, path), "utf8")));
  expect(findings).toEqual([]);
});
