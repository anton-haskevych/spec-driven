import { lstatSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { isRecord } from "../../core/frontmatter";
import { gitAt, stateDir } from "../../core/git";
import { parseJson } from "../../core/json";
import { systemRunner } from "../../core/run";
import { LOCAL_CODEX } from "../sessions";
import { pendingInteractiveLaunches } from "../../launch/managed-terminal-state";
import { sameSource } from "../identity";
import type { WriterSelectionSession } from "./writer-selection";


export function pendingReceiver(cwd: string) {
  const git = gitAt(cwd, systemRunner);
  const state = stateDir(git);
  if (!state.ok) return;
  const launches = pendingInteractiveLaunches(state.value);
  if (!launches.ok) return;
  const matches = launches.value.filter(row => row.target.cwd === cwd);
  const [attempt] = matches;
  if (!attempt || attempt.observed || matches.length !== 1 || !sameSource(attempt.target.installation.source, LOCAL_CODEX)) return;
  const branch = git.out(["symbolic-ref", "-q", "HEAD"]);
  const head = git.out(["rev-parse", "--verify", "HEAD"]);
  if (!branch.ok || !head.ok || branch.value !== "refs/heads/" + attempt.target.branch || head.value !== attempt.target.commit) return;
  return { attempt, state: state.value, file: join(state.value, "launch-witness-" + attempt.id + ".json") };
}

export function readProofFile(file: string) {
  const info = lstatSync(file, { throwIfNoEntry: false });
  if (!info?.isFile() || info.nlink !== 1 || info.size > 64_000 || (process.getuid && info.uid !== process.getuid())) return;
  return readFileSync(file, "utf8");
}

function observedSession(raw: unknown): raw is WriterSelectionSession {
  if (!isRecord(raw) || !isRecord(raw.ref) || !isRecord(raw.ref.source) || !isRecord(raw.active)
    || !Array.isArray(raw.receipts) || raw.receipts.length !== 1) return false;
  const [receipt] = raw.receipts;
  return isRecord(receipt) && receipt.kind === "codex-skill" && isRecord(receipt.observed)
    && !("params" in receipt || "result" in receipt) && raw.active.kind === "codex-skill"
    && isDeepStrictEqual(raw.ref, receipt.ref) && raw.cwd === receipt.cwd;
}

export function witnessedRoot(reservation: NonNullable<ReturnType<typeof pendingReceiver>>) {
  const text = readProofFile(reservation.file);
  const proof = text && parseJson(text);
  if (!text || !isRecord(proof) || !isDeepStrictEqual(reservation.attempt, proof.attempt) || !observedSession(proof.session)) return;
  const [receipt] = proof.session.receipts;
  if (!receipt || !("observed" in receipt) || proof.session.cwd !== reservation.attempt.target.cwd) return;
  return { text, endpoint: proof.endpoint, root: { ref: proof.session.ref, firstTurn: receipt.observed.turnId } };
}

