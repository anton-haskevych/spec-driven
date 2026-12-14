import { statSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { sessionKey } from "../runtime/identity";
import { ideaEdit } from "../runtime/codex/planning-entry-local";
import type { PlanningScope } from "../runtime/codex/planning-evidence";
import { socketInstance } from "../runtime/codex/writer-instance";
import type { WorkingCopy } from "./git-repo";
import { quote, slug } from "./planning-fixture";

function checkout(copy: WorkingCopy) {
  const { dev, ino } = statSync(join(copy.dir, ".git"), { bigint: true });
  return { head: copy.git("rev-parse", "HEAD"), branch: copy.git("symbolic-ref", "HEAD"), dev: String(dev), ino: String(ino) };
}

const digest = (value: unknown) => Bun.CryptoHasher.hash("sha256", JSON.stringify(value), "hex");

export function captureFixture(original: WorkingCopy, pilot: WorkingCopy, scope: PlanningScope) {
  for (const copy of [original, pilot]) copy.git("remote", "remove", "origin");
  const edit = ideaEdit(scope, quote, "Cart totals");
  if (!edit) throw Error("Expected new idea");
  pilot.write(edit.path, edit.text);
  pilot.git("add", "--", edit.path);
  pilot.git("commit", "-qm", "Capture cart totals", "--", edit.path);
  const path = join(pilot.dir, ".git/a.sock");
  const local = relative(process.cwd(), path);
  const endpoint = local.length < path.length ? local : path;
  const socket = Bun.listen({ unix: endpoint, socket: { data() { throw Error("Unexpected connection"); } } });
  try {
    const { cwd, root, revision, author } = scope;
    const key = sessionKey(author);
    const file = join(cwd, ".git/spec-driven-pickup.json.idea-" + digest([key, "initial"]));
    const pin = digest([key, cwd, scope.original, slug, root, revision, endpoint, socketInstance(endpoint),
      checkout(pilot), checkout(original), "approved"]);
    writeFileSync(file, "captured " + pin, { flag: "wx" });
    return { endpoint, close: () => socket.stop(true) };
  } catch (error) {
    socket.stop(true);
    throw error;
  }
}
