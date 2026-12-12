import { isDeepStrictEqual } from "node:util";
import { hostname } from "node:os";
import { sameSource } from "../runtime/identity";
import { CLAUDE_CODE_SOURCE, readActor, sameActor, sameHost } from "../sessions/session-doc";
import { isPlainObject } from "./document";
import type { Intent } from "./outbox";

const ENVELOPE = new Set(["n", "queuedAt", "refused", "session", "actor", "command", "args"]);
const IDENTITY_ALIASES = ["ref", "runtime", "source", "host", "sessionId", "sessionRef", "version", "schemaVersion"];

// Only the local Claude writer can drain a queue. Legacy entries predate qualified actors.
export function replayProblem(intent: Intent): string | undefined {
  const { session, command, args } = intent;
  if (session !== undefined && (!session || session.trim() !== session)) return "invalid session";
  if (Object.keys(intent).some((key) => !ENVELOPE.has(key))) return "unknown session format";
  const actor = readActor(intent.actor);
  if (intent.actor !== undefined && (!actor || !isDeepStrictEqual(actor, intent.actor) || actor.ref.id !== session || !sameHost(actor.host, hostname()) || !sameSource(actor.ref.source, CLAUDE_CODE_SOURCE))) {
    return "unsupported or conflicting session owner";
  }
  if (!isPlainObject(args)) return;
  if ((command === "ask" || command === "note") && session && args.by !== session) return "conflicting author";
  if (command !== "tick") return;
  if (args.session !== session || IDENTITY_ALIASES.some((key) => Object.hasOwn(args, key))) return "conflicting tick session";
  const tick = readActor(args.actor);
  if (actor ? !tick || !isDeepStrictEqual(tick, args.actor) || !sameActor(actor, tick) : args.actor !== undefined) return "conflicting tick owner";
}
