import { writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export interface SavedPack {
  // Where it is and how long, for whoever has to recover it.
  header: string;
  pack: string;
}

export const wholeAnswer = ({ header, pack }: SavedPack) => header + "\n" + pack;

export function savePack(pack: string, other = ""): SavedPack {
  const path = join(tmpdir(), "spec-execute-" + crypto.randomUUID() + ".md");
  const bytes = Buffer.byteLength(pack);
  const header = "Saved result: " + path + "\nAssignment: " + bytes + " bytes before any additional handoffs. Recover cuts here, even if both tags survived.";
  const appendix = other ? "\n\n### Other handoffs for expanded scope\n" + other : "";
  writeFileSync(path, pack + appendix, { flag: "wx", mode: 0o600 });
  return { header, pack };
}
