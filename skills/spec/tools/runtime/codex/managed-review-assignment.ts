import { lstatSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { isRecord } from "../../core/frontmatter";
import { parseJson } from "../../core/json";
import { LOCAL_CODEX } from "../../hooks/codex-scope";
import { resolveIdentity } from "../resolve-identity";
import { inspectCandidate } from "./candidate";
import type { ManagedReviewBinding } from "./managed-review-binding";
import { assignmentCommand, assignmentOutput, type Selection } from "./review-assignment";

function digest(value: unknown) {
  return Bun.CryptoHasher.hash("sha256", JSON.stringify(value), "hex");
}

export function assignmentDirectory(key: string) {
  if (!/^[0-9a-f]{64}$/.test(key)) throw Error("Invalid assignment key");
  return "/tmp/spec-review-" + key;
}

export function invitationKey(binding: ManagedReviewBinding) {
  return digest(binding.confirmation);
}

export function managedAssignmentCommand(binding: ManagedReviewBinding, seat: string, selection: Selection, prompt: string) {
  const { pickup } = binding.scope;
  const script = join(pickup.root, "skills/spec/tools/runtime/codex/managed-review-assignment.ts");
  const selector = digest(assignmentCommand(pickup, seat, selection));
  const output = digest(assignmentOutput(pickup, seat, "", prompt));
  return [process.execPath, script, seat, invitationKey(binding), selector, output].join(" ");
}

async function deliver() {
  const [, , seat, key, selector, expected] = Bun.argv;
  const own = resolveIdentity({ env: process.env, sources: [LOCAL_CODEX] });
  if (!own.ok || process.env.CODEX_HOME || Bun.argv.length !== 6 || !seat || !key || !selector || !expected) return;
  const dir = assignmentDirectory(key);
  const info = lstatSync(dir);
  if (!info.isDirectory() || info.uid !== process.getuid?.() || (info.mode & 0o077)) return;
  const socket = join(dir, "rpc");
  if (!lstatSync(socket).isSocket()) return;
  const assets = inspectCandidate(join(import.meta.dir, "../../../../.."));
  if (!assets.ok) return;
  const child = own.value.id;
  const cwd = realpathSync(process.cwd());
  const response = await fetch("http://localhost/", {
    unix: socket, redirect: "error", method: "POST", signal: AbortSignal.timeout(10_000),
    body: JSON.stringify({ child, cwd, command: Bun.argv.join(" "), assets: assets.value }),
  });
  if (!response.ok) return;
  const output = await response.text();
  const newline = output.indexOf("\n");
  const header = parseJson(output.slice(0, newline));
  if (newline < 1 || Buffer.byteLength(output) > 16_384 || !isRecord(header) || !isRecord(header.pickup) || header.child !== child || header.seat !== seat
    || JSON.stringify({ pickup: header.pickup, seat, child }) !== output.slice(0, newline)
    || header.pickup.cwd !== cwd || header.pickup.root !== assets.value.root || header.pickup.revision !== assets.value.revision
    || digest(JSON.stringify({ pickup: header.pickup, seat, child: "" }) + output.slice(newline)) !== expected) return;
  return output;
}

if (import.meta.main) {
  const output = await deliver().catch(() => undefined);
  if (output) process.stdout.write(output);
  else process.exitCode = 1;
}
