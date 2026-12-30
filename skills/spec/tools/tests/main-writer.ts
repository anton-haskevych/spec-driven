import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { gitAt } from "../core/git";
import type { Runner } from "../core/run";
import { namedSave } from "../publish/named-save";
import { publicationScope } from "../publish/save-scope";
import { stubRunner } from "./stub-runner";

export const base = "a".repeat(40);
const ref = "refs/heads/main";

function checkout(folder: string, name: string, origin: string, path: string, sha: string) {
  return stubRunner([
    [["git", "rev-parse", "--path-format=absolute", "--show-toplevel"], { stdout: folder + "\n" + folder + "/.git\n" }],
    [["git", "rev-parse", "--path-format=absolute"], { stdout: folder + "/.git" }],
    [["git", "symbolic-ref", "-q", "--no-recurse", "HEAD"], { stdout: name === "lane" ? "refs/heads/lane" : ref }],
    [["git", "symbolic-ref"], { code: 1 }],
    [["git", "remote", "get-url"], { stdout: origin }],
    [["git", "remote"], { stdout: "origin" }],
    [["git", "config"], { stdout: origin }],
    [["git", "merge-base"], { stdout: base }],
    [["git", "log"], {}],
    [["git", "diff", "--name-status"], { stdout: "M\0" + path + "\0" }],
    [["git", "--literal-pathspecs", "diff"], { stdout: path + "\0" }],
    [["git", "--no-replace-objects", "diff"], { stdout: path + "\0" }],
    [["git", "--literal-pathspecs", "ls-tree"], { stdout: "100644 blob " + sha + "\t" + path + "\0" }],
    [["git", "hash-object"], { stdout: sha }],
    [["git", "merge-tree"], { stdout: sha + "\0" }],
    ...["ls-tree", "read-tree", "write-tree", "update-index", "update-ref", "check-ref-format", "fetch", "rev-parse"].map(cmd => [["git", cmd], {}] as const),
  ]);
}

export function writer(root: string, name: string, origin = "https://example.test/o/r.git") {
  const folder = root + (name === "field" ? "/clone" : "/work");
  const path = "docs/specs/" + name + "/design.md";
  const remote = root + (name === "other" ? "/other" : "/tip");
  const sha = ({ first: "b", second: "c", field: "d", other: "e", lane: "1" }[name] ?? "f").repeat(40);
  const output = (stdout: string, code = 0) => ({ code, stdout, stderr: "" });
  const stub = checkout(folder, name, origin, path, sha);
  const reads: string[] = [];
  let parent = "", head = "f".repeat(40);
  const runner: Runner = { run(argv, options) {
    const tip = readFileSync(remote, "utf8");
    if (argv[1] === "ls-remote") {
      reads.push(tip);
      return output(tip + "\t" + ref);
    }
    if (argv[1] === "rev-parse" && argv.includes("--quiet")) return output(tip);
    if (argv[2] === "merge-base") return output("", argv.at(-2) === base || argv.at(-2) === tip && [tip, sha].includes(argv.at(-1)!) ? 0 : 1);
    if (argv[1] === "merge") head = argv.at(-1)!;
    if (argv[1] === "merge" || argv[1] === "rev-parse" && /^HEAD(\^\{commit\})?$/.test(argv.at(-1)!)) return output(head);
    if (argv[1] === "commit-tree") {
      parent = argv[argv.indexOf("-p") + 1]!;
      return output(sha);
    }
    if (argv[1] !== "push") return stub.run(argv, options);
    appendFileSync(root + "/sends", [name, parent[0], argv.includes("--no-verify") ? "skip" : "hook"].join(" ") + "\n");
    if (name === "first") {
      writeFileSync(root + "/paused", "");
      while (!existsSync(root + "/resume")) Bun.sleepSync(5);
    }
    if (parent !== tip || !argv.includes("--force-with-lease=" + ref + ":" + tip)) throw Error("wrong parent or lease");
    writeFileSync(remote, sha);
    return output(" \t" + sha + ":" + ref + "\tupdated\n");
  } };
  const git = gitAt(folder, runner);
  const publish = (client = git) => {
    const scope = publicationScope(client, "main", "publish-docs", name);
    return namedSave(client, { scope, folder: "docs/specs/" + name + "/", also: [], source: "f".repeat(40),
      base, bases: { [path]: base }, paths: [path] }, () => undefined).report;
  };
  return { git, reads, publish };
}

if (import.meta.main) console.log(writer(Bun.argv[2]!, "first").publish());
