import { lstatSync, realpathSync } from "node:fs";
import { dirname, join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { isRecord } from "../../../../core/frontmatter";
import { parseJson } from "../../../../core/json";
import { LOCAL_CODEX } from "../../../../hooks/codex-scope";
import { GENERATION } from "../../../../runtime/writer-contract";
import type { CandidateAssets } from "../../../../runtime/codex/candidate";
import { activityChild, helperActivity, reviewHistory, type HelperActivity } from "./helper-activity";
import { codexSession, nativeRoot } from "../../../../runtime/codex/decode";
import { readEntry } from "../../../../runtime/codex/managed-entry-intent";
import type { DelegationEvidence, DelegationProfile } from "./worker-qualification";
import { writerInstance } from "../../../../runtime/codex/writer-instance";

interface ReviewScope {
  common: string;
  generation: string;
  spec: string;
  candidate: CandidateAssets;
  daemon: { cliVersion: string; appServerVersion: string; socketPath: string };
}

type Actor = Pick<DelegationProfile, "machine" | "user"> & { cwd: string };

function read(file: string) {
  const stat = lstatSync(file, { throwIfNoEntry: false });
  if (stat?.isFile() && stat.nlink === 1 && (stat.mode & 0o777) === 0o600 && stat.uid === process.getuid?.()
    && stat.size < 8 * 1024 * 1024 && realpathSync.native(file) === file) return readEntry(file);
}

function completed(result: unknown) {
  if (!isRecord(result) || !isRecord(result.thread)) return;
  const { thread } = result;
  if (typeof thread.id !== "string" || !Array.isArray(thread.turns) || thread.turns.length !== 1) return;
  const [turn] = thread.turns;
  if (!isRecord(turn) || turn.status !== "completed" || turn.itemsView !== "full" || typeof turn.id !== "string"
    || !Array.isArray(turn.items) || !turn.items.every(isRecord) || turn.error != null) return;
  const session = codexSession(result, thread.id, LOCAL_CODEX, new Date(Number(thread.updatedAt) * 1000).toISOString());
  if (session.ok && session.value.status === "idle") return { thread, turn: turn.id, root: turn.rootTurnId, items: turn.items, session: session.value };
}

type Completed = NonNullable<ReturnType<typeof completed>>;

function activeReview(input: Record<string, unknown>, owner: Completed, child: Completed, helper: HelperActivity) {
  const parent = owner.session.ref.id;
  const ack = isRecord(input.ack) && input.ack.turn;
  const [first, ...rest] = owner.items;
  if (!isRecord(ack) || ack.id !== owner.turn || ack.status !== "inProgress" || ack.error != null
    || ack.rootTurnId !== owner.turn || owner.root !== owner.turn || child.root !== owner.turn || child.turn === owner.turn
    || owner.thread.sessionId !== parent || !activityChild(helper, child.thread, parent)
    || !reviewHistory(child.items) || first?.type !== "userMessage" || !Array.isArray(first.content)
    || first.content.length !== 1 || !isRecord(first.content[0])) return false;
  const { text_elements, textElements, ...message } = first.content[0];
  if (![text_elements, textElements].every(value => value === undefined || isDeepStrictEqual(value, []))
    || message.type !== "text" || typeof message.text !== "string" || !/read[ -]only/i.test(message.text)
    || !isDeepStrictEqual(input.input, [message])) return false;
  return owner.items.at(-1)?.phase === "final_answer" && rest.every(item => {
    if (item.type === "reasoning" || item.type === "agentMessage" || item.type === "subAgentActivity") return true;
    return item.type === "collabAgentToolCall" && item.tool === "wait" && item.status === "completed"
      && item.senderThreadId === parent && Array.isArray(item.receiverThreadIds)
      && item.receiverThreadIds.every(id => id === helper.thread)
      && isRecord(item.agentsStates) && Object.keys(item.agentsStates).every(id => id === helper.thread);
  });
}

function explicitReview(owner: Completed, child: Completed) {
  const spawns = owner.items.filter(item => item.type === "collabAgentToolCall" && item.tool === "spawnAgent");
  const [spawn] = spawns;
  return spawns.length === 1 && spawn?.status === "completed" && spawn.senderThreadId === owner.session.ref.id
    && isDeepStrictEqual(spawn.receiverThreadIds, [child.session.ref.id]) && spawn.model == null && spawn.reasoningEffort == null
    && typeof spawn.prompt === "string" && /read[ -]only/i.test(spawn.prompt)
    && child.items.every(item => ["userMessage", "agentMessage", "reasoning", "plan"].includes(String(item.type)))
    && child.items.some(item => item.type === "agentMessage" && item.phase === "final_answer" && typeof item.text === "string" && item.text.trim());
}

export function reviewed(input: Record<string, unknown>, actor: Pick<Actor, "cwd">) {
  const { start } = input;
  const owner = completed(input.owner);
  const child = completed(input.child);
  if (!owner || !child || !isRecord(start) || !isRecord(start.thread) || !nativeRoot(start.thread)
    || !nativeRoot(owner.thread) || start.thread.id !== owner.session.ref.id || start.cwd !== owner.session.cwd
    || start.thread.cwd !== start.cwd || !Array.isArray(start.thread.turns) || start.thread.turns.length
    || child.session.parent?.id !== owner.session.ref.id || owner.session.cwd !== child.session.cwd
    || (start.cwd !== actor.cwd && start.cwd !== dirname(String(input.common)))) return;
  const { model, reasoningEffort } = start;
  if (typeof model !== "string" || !(reasoningEffort === null || typeof reasoningEffort === "string")
    || typeof start.thread.source !== "string" || owner.thread.source !== start.thread.source
    || [owner, child].some(row => row.thread.model !== model || row.thread.reasoningEffort !== reasoningEffort)) return;
  const activities = helperActivity(owner.items);
  if (!activities || activities.size > 1) return;
  const activity = activities.get(child.session.ref.id);
  if (activities.size ? !activity || !activeReview(input, owner, child, activity) : !explicitReview(owner, child)) return;
  return { owner: owner.session, child: child.session, turn: child.turn, model, reasoningEffort,
    rootSource: start.thread.source, approvalPolicy: start.approvalPolicy, sandbox: start.sandbox };
}

// The installer owns the review capture outside the checkout. Never accept
// a capability assertion in a worker prompt or a project setting.
export function installedDelegation(directory: string, scope: ReviewScope, actor: Actor): DelegationEvidence | undefined {
  try {
    const file = join(directory, "crew-delegation.json");
    const text = read(file);
    const input = text && parseJson(text);
    if (!text || !isRecord(input) || input.schema !== 1 || !GENERATION.test(scope.generation)
      || input.common !== scope.common || input.generation !== scope.generation || input.spec !== scope.spec
      || !isDeepStrictEqual(input.candidate, scope.candidate) || !isDeepStrictEqual(input.daemon, scope.daemon)) return;
    const result = reviewed(input, actor);
    if (!result) return;
    const { owner, child, turn, ...settings } = result;
    const source = LOCAL_CODEX;
    const { cliVersion, appServerVersion } = scope.daemon;
    const profile: DelegationProfile = { ...settings, cliVersion, appServerVersion, machine: actor.machine, user: actor.user,
      source, revision: scope.candidate.revision, launcher: "thread/start", generation: scope.generation,
      tools: Bun.CryptoHasher.hash("sha256", text, "hex") };
    const instance = writerInstance(file);
    const current = () => read(file) === text && isDeepStrictEqual(instance, writerInstance(file));
    return {
      current: cwd => ({ profile, state: cwd === actor.cwd && current() ? "ready" : "unavailable" }),
      evidence: () => current() ? { profile, owner, child, turn, completed: true, independentReadOnly: true, inheritedSettings: true,
        outcome: { source, state: "observed", capability: "delegation", reason: "completed native project review" } } : undefined,
    };
  } catch { return; }
}
