import { createHash } from "node:crypto";
import type { Runner } from "../core/run";

const idOf = (text: string) => createHash("sha1").update(`blob ${Buffer.byteLength(text)}\0`).update(text).digest("hex");

// A Git that holds the files of these commits and leaves every other question to `other`. It has no hub.
export function withCommits(other: Runner, commits = new Map<string, Map<string, string>>()) {
  const ok = (stdout: string) => ({ code: 0, stdout, stderr: "" });
  const runner: Runner = { run(argv, options) {
    const files = argv[1] === "ls-tree" && argv.includes("--full-tree") ? commits.get(argv.at(-1)!) : undefined;
    if (files) return ok([...files].map(([path, text]) => `100644 blob ${idOf(text)}\t${path}\0`).join(""));
    if (argv[1] === "cat-file" && argv[2] === "--batch" && commits.size) {
      const texts = new Map([...commits.values()].flatMap((each) => [...each.values()]).map((text) => [idOf(text), text]));
      return ok((options?.stdin ?? "").trim().split("\n").map((id) => `${id} blob ${Buffer.byteLength(texts.get(id)!)}\n${texts.get(id)}\n`).join(""));
    }
    if (argv.join(" ") === "git remote get-url origin") return { code: 1, stdout: "", stderr: "" };
    return other.run(argv, options);
  } };
  return { runner, commits, write(sha: string, path: string, text: string) { commits.set(sha, (commits.get(sha) ?? new Map()).set(path, text)); } };
}
