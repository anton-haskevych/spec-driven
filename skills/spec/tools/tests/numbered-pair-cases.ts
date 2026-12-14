import { expect } from "bun:test";
import { numberedPairStatus, type PairObservation } from "../launch/numbered-pair-status";

export function checkNumberedPair(proof: Parameters<typeof numberedPairStatus>[0]) {
  const status = numberedPairStatus(proof);
  const { actor, cwd, sender, preflight, decisions, targets } = proof;
  const capacity = { other: 1, limit: 3 };
  const snapshot: PairObservation = { actor, cwd, sender, preflight, capacity, attempts: [] };
  const attempt = (i: 0 | 1) => ({
    launch: { schemaVersion: 1 as const, id: crypto.randomUUID(), target: targets[i].target },
    decision: decisions[i]!,
  });
  const first = attempt(0);
  const second = attempt(1);
  const witnessed = (row: typeof first, id: string) => {
    const launch = { ...row.launch, observed: { ref: { source: actor.source, id }, firstTurn: id + "-turn" } };
    const claim = Bun.CryptoHasher.hash("sha256", row.launch.id, "hex");
    return { ...row, launch, witness: { launch, decision: row.decision, sender, claim } };
  };
  const held = witnessed(first, "receiver-one");
  const next = witnessed(second, "receiver-two");
  const blocked = { kind: "blocked", dispatch: false } as const;
  const read = (...attempts: PairObservation["attempts"]) => status({ ...snapshot, attempts });
  expect(status({ ...snapshot, capacity: undefined })).toEqual(blocked);
  expect(status({ ...snapshot, capacity: { ...capacity, other: 2 } })).toEqual(blocked);
  expect(read(second)).toEqual(blocked);
  expect(read(held, next)).toEqual(blocked);
  const missing = { kind: "reconcile", number: targets[0].number, id: first.launch.id, dispatch: false } as const;
  expect(read(first)).toEqual(missing);
  expect(read(first)).toEqual(missing);
  expect(read()).toEqual(blocked);
  expect(read(first, second)).toEqual(blocked);
  expect(read(attempt(0))).toEqual(blocked);
  expect(read(held)).toEqual({ kind: "observed", verified: 1, dispatch: false });
  expect(status({ ...snapshot, sender: "different", attempts: [held] })).toEqual(blocked);
  expect(status({ ...snapshot, actor: { ...actor, id: "other" }, attempts: [held] })).toEqual(blocked);
  expect(read(witnessed(first, "replacement"), second)).toEqual(blocked);
  expect(read(first, second)).toEqual(blocked);
  expect(read(held, { ...second, decision: held.decision })).toEqual(blocked);
  expect(read(held, second)).toEqual({ kind: "reconcile", number: targets[1].number, id: second.launch.id, dispatch: false });
  expect(read(held, attempt(1))).toEqual(blocked);
  expect(read(held, { ...next, witness: held.witness })).toEqual(blocked);
  expect(read(held, { ...next, witness: { ...next.witness, sender: "substitute" } })).toEqual(blocked);
  expect(read(held, witnessed(second, "receiver-one"))).toEqual(blocked);
  expect(read(held, next)).toEqual({ kind: "observed", verified: 2, dispatch: false });
  expect(read(held, second)).toEqual(blocked);
}
