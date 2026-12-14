import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { createExclusive } from "../claims/atomic-file";
import { fullCommit } from "../core/commit";
import { isRecord } from "../core/frontmatter";
import { stateDirIn } from "../core/git";
import { parseJson } from "../core/json";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import { readProofFile } from "../runtime/codex/launch-witness";
import { sameSession, sameSource } from "../runtime/identity";
import type { SessionRef } from "../runtime/sessions";
import { CLAUDE_CODE_SOURCE } from "../sessions/own";
import type { interactiveHost } from "./interactive-request-host";
import { pendingInteractiveLaunches, type PendingInteractiveLaunch } from "./managed-terminal-state";

type Host = Extract<Awaited<ReturnType<typeof interactiveHost>>, { ok: true }>;
export type HeldSnapshot = Omit<Host["snapshot"], "binding" | "numbered" | "choiceBinding">;
interface Context {
  receiver: string;
  owner: string | null;
  reviewedHead: string | null;
  base: { head: string; branch: string; url: string };
}

const record = (common: string, id: string) => join(common, "spec-driven-held-" + id + ".json");
const hash = (value: unknown) => Bun.CryptoHasher.hash("sha256", JSON.stringify(value), "hex");

function encode(host: { snapshot: HeldSnapshot }, delivered: PendingInteractiveLaunch, context: Context) {
  const { common, generation, holder, identity, selected, endpoint, originKey } = host.snapshot;
  return JSON.stringify({ context, key: hash([context, delivered, common, generation, holder, identity, selected, endpoint, originKey]) });
}

function deliveredTo(common: string, ref: SessionRef, cwd: string) {
  const reservations = pendingInteractiveLaunches(stateDirIn(common));
  const claude = sameSource(ref.source, CLAUDE_CODE_SOURCE);
  if (!reservations.ok || (!sameSource(ref.source, LOCAL_CODEX) && !claude)) return;
  const matches = reservations.value.filter(({ id, target, observed }) => (!claude || id === ref.id)
    && target.mode === "babysit" && target.hold && sameSource(target.installation.source, ref.source)
    && target.cwd === cwd && observed && sameSession(observed.ref, ref));
  if (matches.length === 1) return matches[0];
}

export function saveHeldRecord(host: { snapshot: HeldSnapshot; capture: { peerBinding?: string } }, attempt: PendingInteractiveLaunch, context: Context) {
  if (!attempt.observed || !host.capture.peerBinding) return false;
  const { common } = host.snapshot;
  const saved = deliveredTo(common, attempt.observed.ref, attempt.target.cwd);
  if (!saved || !isDeepStrictEqual(saved, attempt)) return false;
  const path = record(common, attempt.id);
  const text = encode(host, saved, context);
  return createExclusive(path, text, crypto.randomUUID()) && readProofFile(path) === text;
}

export function heldRecord(common: string, ref: SessionRef, cwd: string) {
  const attempt = deliveredTo(common, ref, cwd);
  if (!attempt || attempt.target.mode !== "babysit") return;
  const path = record(common, attempt.id);
  const text = readProofFile(path);
  const data = text && parseJson(text);
  if (!isRecord(data) || !isRecord(data.context)) return;
  const { receiver, owner, reviewedHead, base } = data.context;
  if (typeof receiver !== "string" || !/^[a-f0-9]{64}$/.test(receiver) || (owner !== null && typeof owner !== "string")
    || (reviewedHead !== null && reviewedHead !== attempt.target.commit) || !isRecord(base)
    || typeof base.head !== "string" || !fullCommit(base.head) || typeof base.branch !== "string" || typeof base.url !== "string") return;
  const context: Context = { receiver, owner, reviewedHead, base: { branch: base.branch, head: base.head, url: base.url } };
  return {
    attempt, target: attempt.target, context,
    current: (host: { snapshot: HeldSnapshot }) => sameSession(host.snapshot.own, ref) && host.snapshot.cwd === cwd
      && text === encode(host, attempt, context) && readProofFile(path) === text
      && isDeepStrictEqual(attempt, deliveredTo(common, ref, cwd)),
  };
}
