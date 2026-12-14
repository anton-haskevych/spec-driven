import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { serveLaunchProof } from "./installed-launch-proof";

const entry = join(import.meta.dir, "../runtime/codex/interactive-controller.ts");
const { PROOF_CODEX_HOME, PROOF_SOCKET, PROOF_CLAUDE_HOME, PROOF_REVISION, PROOF_ROOT } = process.env;
const setup = [PROOF_CODEX_HOME, PROOF_SOCKET, PROOF_CLAUDE_HOME, PROOF_REVISION, PROOF_ROOT];
if (Bun.main !== entry || !isDeepStrictEqual(Bun.argv.slice(1), [entry, "receive"])
  || !setup.every((value): value is string => typeof value === "string" && !!value)) {
  console.log(JSON.stringify({ ok: false, status: "blocked", reason: "Use the marked receiver checkout and exact receive invocation." }));
  process.exit(1);
}
await serveLaunchProof([...setup, "receive"]);
