import { isDeepStrictEqual } from "node:util";
import { createExclusive } from "../claims/atomic-file";
import type { Holder } from "../claims/remote-payload";
import { stateDirIn } from "../core/git";
import { digest, inviteFile } from "../runtime/claude/interactive-witness";
import { readProofFile } from "../runtime/codex/launch-witness";
import { socketInstance, writerInstance } from "../runtime/codex/writer-instance";
import { sameSource } from "../runtime/identity";
import type { WriterInstallation } from "../runtime/writer-contract";
import { CLAUDE_CODE_SOURCE } from "../sessions/own";
import type { Intent } from "./selected-menu";
import type { interactiveHost } from "./interactive-request-host";
import { pendingInteractiveLaunches, type PendingInteractiveLaunch } from "./managed-terminal-state";
import { menuDigest, numberedHost } from "./numbered-choice";

type Host = Extract<Awaited<ReturnType<typeof interactiveHost>>, { ok: true }>;
interface Scope {
  common: string;
  endpoint: string;
  identity: string[][];
  originKey: string;
  holder: Holder;
}

function proof(scope: Scope, installations: WriterInstallation[], attempt: PendingInteractiveLaunch, witness: string) {
  const { common, endpoint, identity, originKey, holder } = scope;
  const { observed, id, target } = attempt;
  if (!observed || observed.ref.id !== id || !sameSource(observed.ref.source, CLAUDE_CODE_SOURCE)
    || target.mode !== "execute" || !menuDigest(witness)) return;
  const records = pendingInteractiveLaunches(stateDirIn(common));
  if (!records.ok || !isDeepStrictEqual(records.value.find(row => row.id === id), attempt)) return;
  const path = inviteFile(common, id);
  const invitation = readProofFile(path);
  if (!menuDigest(invitation) || readProofFile(path + ".witness") !== witness
    || !isDeepStrictEqual(identity, [socketInstance(endpoint), writerInstance(stateDirIn(common, "writer-floor.json"))])) return;
  const text = digest([attempt, invitation, witness, common, endpoint, identity, originKey, holder, installations]);
  return { path: path + ".stage-a", text };
}

export function recordNumberedDelivery(host: Host, attempt: PendingInteractiveLaunch, witness: string, intent?: Intent) {
  const { numbered, choiceBinding } = host.snapshot;
  if (intent) {
    if (!intent.question || !intent.answer?.endsWith(" --host claude") || !host.capture.matchesRequest(intent.request)
      || !host.capture.matchesQuestion(intent.question) || !host.capture.matchesAnswer(intent.answer)) return;
  } else if (!numbered || numberedHost(numbered) !== "claude" || !choiceBinding || choiceBinding !== host.capture.choiceBinding
    || !host.capture.matchesRequest(numbered.choice)) return;
  const pin = proof(host.snapshot, host.pair, attempt, witness);
  if (pin) createExclusive(pin.path, pin.text, crypto.randomUUID());
}

export function currentNumberedDelivery(scope: Scope, installations: WriterInstallation[], attempt: PendingInteractiveLaunch, witness: string) {
  const pin = proof(scope, installations, attempt, witness);
  return !!pin && readProofFile(pin.path) === pin.text;
}
