import { lstatSync, readFileSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { isRecord } from "../core/frontmatter";
import { REVIEWERS, selectedPersona } from "../runtime/codex/personas";
import { reviewerKey } from "../runtime/codex/review-evidence";
import { reviewPrompts } from "../runtime/codex/review-panel-prompts";
import type { ReviewerSeat } from "../runtime/codex/reviewer-receipts";
import { verdict } from "../runtime/codex/reviewer-receipts-native";
import { slug } from "./planning-fixture";
import type { Writable } from "./tree";

const role = "prior-art-reviewer" satisfies ReviewerSeat["role"];
export const overridePath = `.codex/agents/${role}.toml`;

export function reviewMarker(cwd: string) {
  return "cart-base-" + Bun.CryptoHasher.hash("sha256", cwd, "hex").slice(0, 16);
}

function instructions(cwd: string) {
  return `name = "${role}"
developer_instructions = """
Check earlier discount rules against src/cart.ts. In your overall assessment include the exact reference ${reviewMarker(cwd)} and explain which subtotal the existing percentage uses. Keep the assigned output contract and choose your own verdict.
"""
`;
}

export function seedReviewRoles(pilot: Writable & { dir: string }) {
  pilot.write(".claude/agents/integration-architect.md", "Check the base price used by each discount.");
  pilot.write(`.claude/agents/${role}.md`, "Lower priority Markdown override.");
  pilot.write(overridePath, instructions(realpathSync(pilot.dir)));
}

export function requiredOverride(cwd: string, root: string) {
  const path = join(cwd, overridePath);
  if (selectedPersona(cwd, root, role).file !== path || lstatSync(path).nlink !== 1
    || readFileSync(path, "utf8") !== instructions(cwd)) throw Error("Missing or changed project reviewer");
  return path;
}

export function checkReviewOutput(cwd: string, root: string, result: unknown, mode: "missing" | "reported") {
  const path = requiredOverride(cwd, root);
  if (!isRecord(result) || result.ok !== false || result.kind !== (mode === "missing" ? "blocked" : "synthesize")
    || "tasks" in result || "value" in result || !Array.isArray(result.seats) || !Array.isArray(result.reports)) return false;
  const { seats } = result;
  const { council } = reviewPrompts({ cwd, root, spec: slug });
  const roles = [...council.map(job => job.role), ...REVIEWERS];
  const ids = new Set<string>();
  const reports = new Map<string, string>();
  for (const item of result.reports) {
    if (!isRecord(item) || typeof item.role !== "string" || reports.has(item.role)
      || typeof item.text !== "string" || !item.text.trim()) return false;
    reports.set(item.role, item.text);
  }
  const marker = reviewMarker(cwd);
  const expected = mode === "missing" ? roles.length - 1 : roles.length;
  if (seats.length !== roles.length || reports.size !== expected) return false;
  return roles.every((name, i) => {
    const seat = seats[i];
    if (!isRecord(seat) || seat.role !== name || seat.stage !== (name.startsWith("council-") ? "council" : "specialists")) return false;
    if (name === role && seat.path !== path) return false;
    if (name === role && mode === "missing") return seat.status === "missing" && !reports.has(name)
      && seat.id === undefined && seat.turn === undefined && typeof result.reason === "string" && result.reason.includes(role + " (missing)");
    if (seat.status !== "reported" || typeof seat.id !== "string" || !seat.id.trim() || ids.has(reviewerKey(seat.id))
      || typeof seat.turn !== "string" || !seat.turn.trim()) return false;
    ids.add(reviewerKey(seat.id));
    const text = reports.get(name);
    if (!text) return false;
    if (name !== role) return !text.includes(marker);
    try { verdict(text); } catch { return false; }
    return text.indexOf(marker) > text.indexOf("## Overall assessment") && text.indexOf(marker) === text.lastIndexOf(marker);
  });
}
