import { validClaimSha } from "../../claims/remote-documents";
import { isRecord } from "../../core/frontmatter";
import { gitAt } from "../../core/git";
import { parseJson } from "../../core/json";
import { type EditDeps } from "../managed-edit";
import { editProof, entryBinding, type EntryReceipt } from "./entry-success";
import { entryFile, pendingIntent, readEntry, successFile, type EntryOperation } from "./managed-entry-intent";

export function originalProof<T extends Pick<EditDeps, "own" | "holder" | "runner">>(cwd: string, op: EntryOperation, deps: T) {
  const path = entryFile(gitAt(cwd, deps.runner), deps.own, op.target);
  if (!path.ok) return;
  const intent = readEntry(path.value);
  const file = successFile(path.value);
  const text = readEntry(file);
  if (!intent || !text) return;
  const saved = parseJson(text);
  if (!isRecord(saved) || saved.schema !== 2) return;
  const { nonce, claim, pickup, board } = saved;
  if (typeof nonce !== "string" || !nonce || typeof claim !== "string" || typeof pickup !== "string"
    || typeof board !== "string" || !(board === "branch" || board === "board-off" || validClaimSha(board))) return;
  const receipt: EntryReceipt = {
    schema: 1, nonce, binding: entryBinding(cwd, op, deps, intent), claim, pickup,
    registration: board === "branch" || board === "board-off" ? { kind: "skipped", reason: board } : { kind: "registered", sha: board },
  };
  const proof = editProof(cwd, op, receipt, deps);
  if (!proof) return;
  return { receipt, proof, current: () => pendingIntent({ file, text }) && proof.current() };
}

