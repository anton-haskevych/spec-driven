import { isDeepStrictEqual } from "node:util";
import { isRecord } from "../../../../core/frontmatter";
import type { Result } from "../../../../core/result";
import type { WorkerReservation } from "../../../../crew/worker-ownership";
import type { CapabilityOutcome } from "../../../../runtime/capabilities";
import { sameSession, sameSource } from "../../../../runtime/identity";
import type { RuntimeSession } from "../../../../runtime/sessions";

type Actor = Pick<WorkerReservation, "machine" | "user" | "revision" | "cwd" | "source">;
export interface DelegationProfile extends Omit<Actor, "cwd"> {
  cliVersion: string;
  appServerVersion: string;
  launcher: "thread/start";
  rootSource: string;
  model: string;
  reasoningEffort: string | null;
  approvalPolicy: unknown;
  sandbox: unknown;
  tools: string;
  // Changes when the authority replaces or revokes the underlying evidence.
  generation: string;
}

interface VerifiedDelegation {
  profile: DelegationProfile;
  outcome: CapabilityOutcome;
  owner: RuntimeSession;
  child: RuntimeSession;
  turn: string;
  inheritedSettings: boolean;
  independentReadOnly: boolean;
  completed: boolean;
}

// The launch authority owns these observations. Neither the request nor the
// worker can provide its own evidence. Busy describes seats, not support.
export interface DelegationEvidence {
  current(cwd: string): { profile: DelegationProfile; state: "ready" | "busy" | "unsupported" | "contradicted" | "unavailable" };
  evidence(): VerifiedDelegation | undefined;
}

const digest = (value: unknown) => Bun.CryptoHasher.hash("sha256", JSON.stringify(value), "hex");
const token = (s: unknown) => typeof s === "string" && !!s.trim() && s.trim() === s;
export const unverified = { ok: false, reason: "worker delegation unverified for this launch configuration" } as const;

function matches(profile: DelegationProfile, actor: Actor) {
  const { source, machine, user, revision, rootSource, launcher, cliVersion, appServerVersion,
    tools, generation, model, reasoningEffort, approvalPolicy, sandbox } = profile;
  return source.runtime === "codex" && sameSource(source, actor.source)
    && machine === actor.machine && user === actor.user && revision === actor.revision
    && launcher === "thread/start" && ["cli", "exec", "vscode"].includes(rootSource)
    && [source.key, machine, user, revision, cliVersion, appServerVersion, tools, generation, model].every(token)
    && (reasoningEffort === null || token(reasoningEffort))
    && (token(approvalPolicy) || (isRecord(approvalPolicy) && Object.keys(approvalPolicy).length > 0))
    && isRecord(sandbox) && token(sandbox.type);
}

function verify(profile: DelegationProfile, evidence?: VerifiedDelegation) {
  if (!evidence || !isDeepStrictEqual(profile, evidence.profile)) return;
  const { outcome, owner, child } = evidence;
  if (outcome.capability !== "delegation" || outcome.state !== "observed" || !sameSource(outcome.source, profile.source)
    || ![owner.ref.id, child.ref.id, evidence.turn].every(token) || sameSession(owner.ref, child.ref)
    || !sameSource(owner.ref.source, profile.source) || !sameSource(child.ref.source, profile.source)
    || owner.parent || owner.continuation || !child.parent || !sameSession(child.parent, owner.ref)
    || child.continuation || child.attention || child.status !== "idle" || child.cwd !== owner.cwd
    || evidence.inheritedSettings !== true || evidence.independentReadOnly !== true || evidence.completed !== true) return;
  return { profile, configuration: digest(profile), proof: digest(evidence) };
}

export interface LaunchSupport {
  configuration: string;
  proof: string;
  current(): boolean;
  accepts(reply: Record<string, unknown>): boolean;
}

type Runtime = Pick<DelegationProfile, "cliVersion" | "appServerVersion">;

export interface DelegationSupport {
  check(actor: Actor): Result<LaunchSupport>;
}

const authorities = new WeakMap<DelegationEvidence, VerifiedSupport>();

export function delegationSupport(source: DelegationEvidence, runtime?: Runtime): DelegationSupport {
  const authority = authorities.get(source) ?? new VerifiedSupport(source);
  authorities.set(source, authority);
  return { check: actor => authority.check(actor, runtime) };
}

class VerifiedSupport {
  private verified?: ReturnType<typeof verify>;
  private readonly revoked = new Set<string>();

  constructor(private readonly observations: DelegationEvidence) {}

  check(actor: Actor, runtime?: Runtime): Result<LaunchSupport> {
    try {
      const { state, profile } = structuredClone(this.observations.current(actor.cwd));
      if (state === "unsupported" || state === "contradicted") {
        this.revoked.add(profile.generation);
        this.verified = undefined;
        return { ok: false, reason: "worker delegation " + state + " for this launch configuration" };
      }
      if ((runtime && (profile.cliVersion !== runtime.cliVersion || profile.appServerVersion !== runtime.appServerVersion))
        || (state !== "ready" && state !== "busy") || !matches(profile, actor) || this.revoked.has(profile.generation)) {
        this.verified = undefined;
        return unverified;
      }
      if (!isDeepStrictEqual(this.verified?.profile, profile)) {
        this.verified = undefined;
        this.verified = verify(profile, this.observations.evidence());
      }
      const saved = this.verified;
      if (!saved) return unverified;
      const current = () => this.current(actor.cwd, saved);
      const accepts = (reply: Record<string, unknown>) => {
        const { model, reasoningEffort, approvalPolicy, sandbox, rootSource } = profile;
        if (isRecord(reply.thread) && reply.thread.source === rootSource && reply.model === model
          && reply.reasoningEffort === reasoningEffort && isDeepStrictEqual(reply.approvalPolicy, approvalPolicy)
          && isDeepStrictEqual(reply.sandbox, sandbox)) return current();
        this.revoked.add(saved.profile.generation);
        this.verified = undefined;
        return false;
      };
      return current() ? { ok: true, value: { configuration: saved.configuration, proof: saved.proof, current, accepts } } : unverified;
    } catch {
      this.verified = undefined;
      return unverified;
    }
  }

  private current(cwd: string, saved: NonNullable<ReturnType<typeof verify>>) {
    if (this.verified !== saved) return false;
    try {
      const { profile, state } = this.observations.current(cwd);
      if (state === "unsupported" || state === "contradicted") this.revoked.add(saved.profile.generation);
      if ((state === "ready" || state === "busy") && isDeepStrictEqual(profile, saved.profile)) return true;
    } catch { /* A failed refresh cannot authorize a send. */ }
    this.verified = undefined;
    return false;
  }
}
