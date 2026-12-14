import { realpathSync } from "node:fs";
import { join, sep } from "node:path";
import { isDeepStrictEqual } from "node:util";
import type { RuntimeBoardInputs } from "../../board/load";
import { claimOriginKey } from "../../claims/managed-store";
import { managedStatus, type ManagedStatusDeps } from "../../commands/managed-status";
import { fullCommit } from "../../core/commit";
import { gitAt, gitCommonDir, stateDirIn } from "../../core/git";
import type { Result } from "../../core/result";
import { systemRunner } from "../../core/run";
import { LOCAL_CODEX } from "../../hooks/codex-scope";
import { terminalWord } from "../../launch/request";
import { SPEC_NAME } from "../../launch/title";
import { CLAUDE_CODE_SOURCE } from "../../sessions/own";
import { withWorkspaceLease } from "../../workspaces/coordination";
import { activeHandoffCatalog } from "../claude/active-handoff-readers";
import { activePlanWriter } from "../claude/active-plan-writer";
import type { ClaudePairedDeps } from "../claude/paired-entry";
import { readPickupTurns } from "../claude/pickup-authority-transcript";
import { sameSession, sameSource, sessionKey } from "../identity";
import type { SessionSnapshot } from "../sessions";
import { managedReaders } from "./managed";
import { entryTips } from "./managed-entry-claim";
import { publishedReviewPlan } from "./managed-review-plan";
import { brief } from "./pickup-native";
import type { runReviewBridge } from "./review-bridge";
import { reviewCheckout } from "./review-commit";
import { writerInstance } from "./writer-instance";

type Writer = NonNullable<Awaited<ReturnType<typeof activePlanWriter>>>;
type BridgeRequest = Pick<Parameters<typeof runReviewBridge>[0], "cwd" | "revision" | "skill" | "request">;

export interface ManagedReviewAuthor extends ManagedStatusDeps {
  home: string;
  caller: Writer["caller"];
  pin: Writer["pin"];
  generation: string;
}

export interface ReviewPublication {
  spec: string;
  cwd: string;
  common: string;
  originKey: string;
  generation: string;
  holder: ManagedReviewAuthor["holder"];
  author: ManagedReviewAuthor["own"];
  branch: string;
  head: string;
  defaultBranch: string;
  main: string;
  recordHead: string | null;
  plan: { kind: "files" } | { kind: "joined"; version: number };
}

type Scope = {
  shared: true;
  action: "invite-review";
  publication: ReviewPublication;
  reviewer: { kind: "fresh-root"; source: typeof LOCAL_CODEX; installation: Writer["pin"]["codex"] };
};

// A trusted reader supplies the author's publication and the separate review
// decision. Neither a caller flag nor seeing a plan on origin grants either.
export interface ManagedReviewAuthority {
  read(): Promise<Result<{ scope: Scope; publicationTurn: string; reviewTurn: string; approved: true; unanswered: false }>>;
}

const changed = { ok: false, reason: "Cannot confirm the approved Claude publication and independent Codex review. Refresh the plan." } as const;

export type ReviewHost = ManagedReviewAuthor & { reviewSessions: ManagedReviewAuthor["refreshSessions"] };

export async function activeReviewAuthor(deps?: ClaudePairedDeps): Promise<ReviewHost | undefined> {
  const writer = await activePlanWriter(deps);
  if (!writer) return;
  const { caller, generation, pin } = writer;
  const native = await managedReaders(caller.cwd, "claude", deps?.managed);
  if (!native.ok || native.value.common !== caller.common || !sameSession(native.value.own, caller.ref)) return;
  const floor = stateDirIn(caller.common, "writer-floor.json");
  const originalFloor = writerInstance(floor);
  return {
    caller, generation, pin, home: writer.home, runner: systemRunner, own: native.value.own, holder: native.value.holder,
    read: native.value.read,
    // The invitation requires a sole author. During delivery the reviewer
    // and its children must be visible to currentRecipient. Observe both
    // hosts without running the author-only writer or loading board state.
    async reviewSessions() {
      const catalog = await activeHandoffCatalog(caller, deps);
      if (!catalog || !isDeepStrictEqual(catalog.codex, pin.codex)) return changed;
      const fresh = await native.value.refreshWorkspace();
      if (!fresh.ok) return fresh;
      if (!isDeepStrictEqual(writerInstance(floor), originalFloor)
        || !isDeepStrictEqual(fresh.value.claudeProcesses.get(sessionKey(caller.ref)),
          { pid: caller.pid, procStart: caller.procStart })) return changed;
      return { ok: true, value: fresh.value.snapshot };
    },
    async refreshSessions() {
      const snapshot = await writer.current();
      return snapshot ? { ok: true, value: snapshot } : changed;
    },
  };
}

function token(id: string) {
  return typeof id === "string" && terminalWord(id) && id === id.trim() && id !== "-";
}

export function soleReviewAuthor(snapshot: SessionSnapshot, { own, caller: { cwd } }: ManagedReviewAuthor) {
  const root = snapshot.sessions.find(s => sameSession(s.ref, own));
  return root?.status === "busy" && !root.attention && !root.parent && !root.continuation
    && snapshot.coverage.some(c => sameSource(c.source, LOCAL_CODEX) && c.state === "complete")
    && snapshot.sessions.every(s => {
      if (sameSession(s.ref, own)) return true;
      const path = realpathSync.native(s.cwd);
      return path !== cwd && !path.startsWith(cwd + sep);
    });
}

export function managedReviewScope(spec: string, author: ManagedReviewAuthor, inputs: RuntimeBoardInputs): Scope | undefined {
  const { caller: { cwd, common }, pin: { head, branch, originKey, codex }, generation, own, holder } = author;
  const { plans, base, documents, remoteDocuments, worktrees } = inputs;
  const tree = worktrees.find(row => row.path === cwd);
  if (!tree || tree.locked || tree.head !== head || "refs/heads/" + tree.branch !== branch || !tree.branch
    || documents.some(row => row.claim.spec === spec) || remoteDocuments?.some(row => row.document.claim.spec === spec)) return;
  const tips = entryTips(inputs);
  const joined = plans.joined(spec);
  const publication: ReviewPublication = {
    spec, cwd, common, generation, author: own, holder, originKey, branch: tree.branch, head,
    defaultBranch: base.branch, main: tips.main, recordHead: tips.record,
    plan: joined ? { kind: "joined", version: joined.spec.planVersion } : { kind: "files" },
  };
  return { shared: true, action: "invite-review", publication,
    reviewer: { kind: "fresh-root", source: LOCAL_CODEX, installation: codex } };
}

// Import only. The bridge's stored pickup is exclusive to a local Codex
// author. Never write one here or reinterpret a Claude id as a Codex thread.
export async function inviteManagedReview(spec: string, authority: ManagedReviewAuthority,
  bind: () => Promise<ManagedReviewAuthor | undefined> = activeReviewAuthor, readTurns = readPickupTurns) {
  try {
    if (typeof spec !== "string" || !SPEC_NAME.test(spec) || typeof authority?.read !== "function") return changed;
    const deps = await bind();
    if (!deps) return changed;
    const { runner, caller, pin, generation, own, holder, home } = deps;
    const { cwd, common, assetsAtEntry } = caller;
    const { head, branch, originKey, codex } = pin;
    if (caller.kind !== "claude-entry" || !token(caller.selectionId) || !token(generation) || !token(own.id)
      || !sameSource(own.source, CLAUDE_CODE_SOURCE) || !sameSession(own, caller.ref)
      || !branch.startsWith("refs/heads/") || !fullCommit(head) || !codex.enabled
      || codex.revision !== assetsAtEntry.revision || codex.version !== assetsAtEntry.version) return changed;
    const git = gitAt(cwd, runner);
    const bound = structuredClone({ caller, pin, generation, own, holder, home });
    const baseline = await authority.read();
    if (!baseline.ok) return changed;
    const approval = structuredClone(baseline.value);
    const { publicationTurn, reviewTurn } = approval;
    const transcript = () => readTurns(home, cwd, own.id, AbortSignal.timeout(5_000));
    const turns = await transcript();
    if (!turns || turns.current.id !== reviewTurn || !turns.turns.some(t => t.id === publicationTurn && t.final)) return changed;

    return await withWorkspaceLease(cwd, runner, async verify => {
      const read = await deps.read();
      if (!read.ok) return read;
      const scope = managedReviewScope(spec, deps, read.value);
      if (!scope) return changed;
      const { publication } = scope;
      const { plans } = read.value;
      const tips = entryTips(read.value);
      if (!isDeepStrictEqual(approval, { scope, publicationTurn, reviewTurn, approved: true, unanswered: false })) return changed;
      const status = await managedStatus(cwd, { spec }, {
        ...deps, read: async () => read,
        async refreshSessions() {
          const fresh = await deps.refreshSessions();
          if (!fresh.ok) return fresh;
          const latest = await authority.read();
          if (!latest.ok || !isDeepStrictEqual(approval, latest.value) || !isDeepStrictEqual(turns, await transcript())
            || !soleReviewAuthor(fresh.value, deps) || !isDeepStrictEqual(tips, entryTips(read.value))) return changed;
          return fresh;
        },
      });
      if (!status.ok) return status;
      const dir = gitCommonDir(git);
      const origin = claimOriginKey(git);
      const { root, revision } = codex;
      const target = { schema: 2, mode: "review", spec, cwd, original: cwd, head, root, revision, outgoing: sessionKey(own) } as const;
      if (!dir.ok || dir.value !== common || !origin.ok || !origin.value || origin.value !== originKey
        || !await publishedReviewPlan(git, publication, plans)
        || !reviewCheckout(target, runner).ok
        || !isDeepStrictEqual(bound, { caller: deps.caller, pin: deps.pin, generation: deps.generation, own: deps.own, holder: deps.holder, home: deps.home })
        || !verify().ok) return changed;
      const entry = { cwd, revision, skill: join(root, "skills/spec/SKILL.md"), request: { mode: "review", name: spec } } as const satisfies BridgeRequest;
      return { ok: true, value: { ...approval, entry, input: [{ type: "text", text: brief(target) }], status: status.value } };
    });
  } catch { return changed; }
}
