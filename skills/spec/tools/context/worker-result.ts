import { writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export function retainResult(pack: string, other: string): string {
  const path = join(tmpdir(), "spec-execute-" + crypto.randomUUID() + ".md");
  const bytes = Buffer.byteLength(pack);
  const header = "Saved result: " + path + "\nAssignment: " + bytes + " bytes before any additional handoffs. Recover cuts here, even if both tags survived.";
  const appendix = other ? "\n\n### Other handoffs for expanded scope\n" + other : "";
  writeFileSync(path, pack + appendix, { flag: "wx", mode: 0o600 });
  return header + "\n" + pack;
}
