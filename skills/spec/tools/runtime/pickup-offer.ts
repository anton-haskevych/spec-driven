import { lstatSync } from "node:fs";
import { join } from "node:path";
import { changeIfUnchanged, readIfPresent } from "../claims/atomic-file";
import { sessionKey } from "./identity";
import type { SessionRef } from "./sessions";

const hash = (value: unknown) => Bun.CryptoHasher.hash("sha256", JSON.stringify(value), "hex");

export function pickupOffer(common: string, own: SessionRef, turn: string, evidence: unknown) {
  const file = join(common, "spec-driven-pickup-" + hash([sessionKey(own), turn]));
  const proposed = hash(evidence);
  function read() {
    const stat = lstatSync(file, { throwIfNoEntry: false });
    if (stat && (!stat.isFile() || stat.nlink !== 1)) throw Error("Unsafe pickup evidence");
    return readIfPresent(file);
  }
  return {
    show() {
      const previous = read();
      return previous === proposed || (previous === undefined && changeIfUnchanged(file, undefined, proposed));
    },
    current: () => read() === proposed,
    select(choice: unknown) {
      const selected = JSON.stringify([proposed, hash(choice)]);
      const current = () => read() === selected;
      return current() || changeIfUnchanged(file, proposed, selected) ? current : undefined;
    },
  };
}
