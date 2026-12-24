import { isDeepStrictEqual } from "node:util";
import type { RowStore } from "../../core/run-action";
import type { CrewStore } from "../actions/worker-row";
import { changeRotation, type Rotation } from "../rules/rotation";

export function rotationRow(store: CrewStore, id: string): RowStore<Rotation> {
  const rowOf = (rotations: readonly Rotation[]) => rotations.find((each) => each.id === id);
  return {
    read: () => rowOf(store.read().rotations),
    save(from, to) {
      if (!to) return "a rotation's row is never deleted";
      const saved = store.change((crews) => isDeepStrictEqual(rowOf(crews.rotations), from) ? changeRotation(crews, from, to) : { ok: false, reason: "somebody changed this rotation meanwhile" });
      return saved.ok ? undefined : saved.reason;
    },
  };
}
