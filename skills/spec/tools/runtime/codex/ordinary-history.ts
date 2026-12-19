import { isRecord } from "../../core/frontmatter";
import { assignmentDigest } from "./worker-start-native";
import { bootstrapPin, type WorkerHandle } from "../../crew/worker-ownership";
import { matchesMessage } from "./interactive-message";

export function checkAssignment(content: unknown, { reservation: r, session }: WorkerHandle) {
  const [message, skill] = Array.isArray(content) ? content : [];
  const { spec, kind, id } = r.target;
  const request = [kind, spec, id, ...(r.checkout?.hold ? ["hold"] : [])].join(" ");
  const text = isRecord(message) && message.text;
  const what = kind === "execute" ? "phase" : "PR group";
  if (typeof text !== "string" || !isRecord(skill) || typeof skill.path !== "string"
    || !skill.path.endsWith("/skills/spec/SKILL.md")
    || !matchesMessage(content, [{ type: "text", text }, { type: "skill", name: "spec", path: skill.path }])
    || !text.startsWith("Assigned crew member. Use the ordinary crew section in native-entry.md.\nRequest: " + request
      + "\nExpected package revision: " + r.revision + "\n")
    || text.split("\n")[4] !== "Spec " + spec + " · " + what + " " + id + " · tree " + r.cwd)
    throw Error("original worker assignment changed");
  const digest = assignmentDigest([{ type: "text", text }, { type: "skill", name: "spec", path: skill.path }]);
  if (r.checkout?.bootstrap && r.checkout.bootstrap !== bootstrapPin(r, session, digest))
    throw Error("original worker input changed");
  return skill.path;
}
