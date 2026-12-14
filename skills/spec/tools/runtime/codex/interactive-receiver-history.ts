import { join, relative } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { fullCommit } from "../../core/commit";
import { isRecord } from "../../core/frontmatter";
import { gitAt } from "../../core/git";
import { phaseInFlightFile } from "../../core/in-flight";
import { parseJson } from "../../core/json";
import { systemRunner } from "../../core/run";
import { resolveSpec } from "../../core/spec-folders";
import type { PendingInteractiveLaunch } from "../../launch/managed-terminal-state";
import { launchTitle } from "../../launch/title";
import { launchPrompt } from "./launch";
import { entryFile, readEntry, successFile } from "./managed-entry-intent";
import { fileCommits } from "./shared-handoff-scope";
import { matchesMessage } from "./terminal-proof";
import type { WriterSelectionSession } from "./writer-selection";

export function receiverHistory(attempt: PendingInteractiveLaunch, generation: string, receiver: unknown) {
  const { target, observed } = attempt;
  if (!observed || target.mode !== "execute") return;
  const { firstTurn, ref } = observed;
  const { spec, phase, cwd, branch, commit } = target;
  const git = gitAt(cwd, systemRunner);
  const file = entryFile(git, ref, target);
  if (!file.ok) return;
  const paths = [file.value, successFile(file.value), file.value + ".installed"];
  const saved = paths.map(readEntry);
  const [entry, success, installed] = saved;
  if (!entry || !success || !installed) return;
  const intent = parseJson(entry);
  const marker = parseJson(installed);
  if (!isRecord(intent) || !isRecord(intent.target) || intent.generation !== generation || intent.mode !== "execute"
    || intent.stage !== "claim" || !isDeepStrictEqual(intent.own, ref) || intent.cwd !== cwd || intent.target.spec !== spec
    || intent.target.phase !== phase || intent.target.branch !== branch || intent.target.head !== commit
    || !isRecord(marker) || marker.stage !== "ready" || marker.turn !== firstTurn) return;
  const registered = parseJson(success);
  const pause = intent.target.docs === "main" && isRecord(intent.execute) && intent.execute.plan === "files"
    && isRecord(registered) && typeof registered.board === "string" && fullCommit(registered.board);
  return {
    current: () => isDeepStrictEqual(paths.map(readEntry), saved),
    noteOnly(head: string) {
      if (!pause || readEntry(file.value + ".ticks") !== undefined) return false;
      if (head === commit) return true;
      const folder = resolveSpec(cwd, spec);
      if (typeof folder === "string") return false;
      const path = relative(cwd, join(folder.dir, phaseInFlightFile(phase)));
      return fileCommits(git, commit, head, path)?.length === 1;
    },
    matches: (thread: Record<string, unknown>) => matchesDelivery(attempt, receiver, thread),
  };
}

export function matchesDelivery(attempt: PendingInteractiveLaunch, receiver: unknown, thread: Record<string, unknown>) {
  const { target, observed } = attempt;
  if (!observed) return false;
  const { firstTurn, ref } = observed;
  const { spec, phase, cwd, installation: { root, skill, revision, version } } = target;
  const selected = { type: "skill", name: "spec", path: skill };
  const expected = [{ type: "text", text: launchPrompt(target) }, selected];
  if (thread.ephemeral !== false || thread.name !== launchTitle(spec, target.mode, phase)
    || !Array.isArray(thread.turns) || thread.turns.length < 2) return false;
  const [turn, ...later] = thread.turns;
  if (!isRecord(turn) || turn.id !== firstTurn || turn.status !== "completed" || !Array.isArray(turn.items)
    || later.some(other => !isRecord(other) || other.id === firstTurn)) return false;
  const [message, ...rest] = turn.items;
  if (!isRecord(message) || message.type !== "userMessage" || typeof message.id !== "string"
    || !matchesMessage(message.content, expected)
    || rest.some(item => !isRecord(item) || item.type === "userMessage" || item.id === message.id)) return false;
  const witness: WriterSelectionSession = {
    ref, cwd, active: { kind: "codex-skill", turn: { id: firstTurn, status: "inProgress" } },
    receipts: [{ kind: "codex-skill", ref, cwd, observed: {
      threadId: ref.id, cwd, turnId: firstTurn, messageId: message.id, skill: selected,
    }, assetsAtLoad: { root, version, revision } }],
  };
  return Bun.CryptoHasher.hash("sha256", JSON.stringify(witness), "hex") === receiver;
}
