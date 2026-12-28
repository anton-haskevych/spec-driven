import type { Git } from "../core/git";
import { fullCommit } from "../core/commit";
import { requireValue } from "./save-scope";
import type { CapturedDocs } from "./scoped-docs";

const prefix = (id: string) => "refs/spec-saves/" + id + "/";

export function pins(git: Git, id: string, capture: CapturedDocs, op: "create" | "verify" | "delete") {
  const inputs = [...new Set([capture.source, capture.base, ...Object.values(capture.bases)])];
  if (!inputs.every(fullCommit)) throw Error("invalid document source");
  const commands = inputs.map((sha, i) => op + " " + prefix(id) + i + (op === "delete" ? "" : " " + sha) + "\n").join("");
  requireValue(git.out(["update-ref", "--no-deref", "--stdin"], { stdin: commands }));
}

export function pinProposal(git: Git, id: string, commit?: string) {
  if (commit && !fullCommit(commit)) throw Error("invalid document proposal");
  const ref = prefix(id) + "proposal";
  requireValue(git.out(["update-ref", "--no-deref", "--stdin"], { stdin: commit ? "update " + ref + " " + commit + "\n" : "delete " + ref + "\n" }));
}
