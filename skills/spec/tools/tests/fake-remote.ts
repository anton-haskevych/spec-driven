import { createHash } from "node:crypto";
import { encodeRemotePayload, type RemoteClaim, type RemotePayload } from "../claims/remote-payload";
import type { Lease, RemotePort } from "../claims/remote";

export interface FakeRemote extends RemotePort {
  refs: Map<string, RemoteClaim>;
  branches: Set<string>;
  offline: boolean;
}

const UNREACHABLE = { kind: "offline", reason: "origin unreachable" } as const;

// An in-memory origin for claims with git's lease rules, held to remote-port-contract.ts.
export function fakeRemote(initial: readonly RemoteClaim[] = [], branches: readonly string[] = ["main"]): FakeRemote {
  let pushes = 0;
  const key = (spec: string, phase: string) => `${spec}/${phase}`;
  const remote: FakeRemote = {
    refs: new Map(initial.map((claim) => [key(claim.claim.spec, claim.claim.phase), claim])),
    branches: new Set(branches),
    offline: false,
    prepare: (payload) => ({ ok: true, value: { ...payload, sha: createHash("sha1").update(`${++pushes}`).digest("hex"), body: encodeRemotePayload(payload.claim, payload.holder) } }),
    push({ claim, holder, sha }, lease) {
      if (remote.offline) return UNREACHABLE;
      const at = key(claim.spec, claim.phase);
      const current = remote.refs.get(at)?.sha;
      if ((lease.kind === "absent" && current) || (lease.kind === "at" && current !== lease.sha)) return { kind: "refused" };
      remote.refs.set(at, { claim, holder, sha });
      return { kind: "pushed" };
    },
    remove(spec, phase, sha) {
      if (remote.offline) return UNREACHABLE;
      if (remote.refs.get(key(spec, phase))?.sha !== sha) return { kind: "refused" };
      remote.refs.delete(key(spec, phase));
      return { kind: "pushed" };
    },
    fetch: () => (remote.offline ? { ok: false, reason: UNREACHABLE.reason } : { ok: true, value: [...remote.refs.values()] }),
    hasBranch: (branch) => (remote.offline ? undefined : remote.branches.has(branch)),
  };
  return remote;
}

// Both halves at once, with the commit it pushed.
export function pushTo(port: Pick<RemotePort, "prepare" | "push">, payload: RemotePayload, lease: Lease) {
  const ready = port.prepare(payload);
  if (!ready.ok) throw Error(ready.reason);
  const pushed = port.push(ready.value, lease);
  return pushed.kind === "pushed" ? { ...pushed, sha: ready.value.sha } : pushed;
}
