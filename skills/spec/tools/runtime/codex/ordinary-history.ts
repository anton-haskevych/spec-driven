import { isRecord } from "../../core/frontmatter";
import type { WorkerHandle } from "../../crew/worker-ownership";
import { matchesMessage } from "./interactive-message";

export function checkAssignment(content: unknown, { reservation: r }: WorkerHandle) {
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
}

export function preClaimRefusal(handle: WorkerHandle, actions: readonly Record<string, unknown>[]) {
  if (handle.reservation.target.kind !== "execute") return false;
  const [last] = actions;
  if (!last || last.type !== "commandExecution" || last.status !== "failed" || typeof last.aggregatedOutput !== "string"
    || !/writer protection: (worker pickup refused before dispatch: )?workspace lease held/.test(last.aggregatedOutput)) return false;
  return actions.every(item => {
    if (item.type !== "commandExecution" || typeof item.command !== "string") return false;
    const command = item.command.replace(/^(?:\/bin\/)?(?:ba|z)sh -lc '([^']+)'$/, "$1");
    if (/[;&|`$<>\n]/.test(command)) return false;
    if (/^(?:pwd|ls|cat|head|tail|rg|fd|git (?:status|log|rev-parse|branch --show-current))(?: |$)/.test(command))
      return item !== last && !/\s(?:-x|--exec|--pre|--output)\b/.test(command);
    const { spec, id } = handle.reservation.target;
    const args = command.replaceAll(/["']/g, "").split(/\s+/);
    if (args.shift() !== "bun" || !args.shift()?.endsWith("/codex.ts")) return false;
    if (item !== last && args.length === 1 && args[0] === "--assets") return true;
    while (args[0] === "--revision" || args[0] === "--skill") args.splice(0, 2);
    if (args.splice(0, 4).join(" ") !== "--request execute " + spec + " " + id) return false;
    return !args.length || args.join(" ") === "-- context execute " + spec + " " + id;
  });
}
