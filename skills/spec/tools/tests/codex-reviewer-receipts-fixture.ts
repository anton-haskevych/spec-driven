import { realpathSync } from "node:fs";
import { join } from "node:path";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import { REVIEWERS } from "../runtime/codex/personas";
import { launchPickup } from "../runtime/codex/pickup-native";
import { pendingPickup, reservePickup, type Pickup } from "../runtime/codex/pickup-state";
import { reviewerPrompt, type ReviewPanel, type ReviewerSeat } from "../runtime/codex/reviewer-receipts";
import type { ReviewerReads } from "../runtime/codex/reviewer-receipts-native";
import { nativeThread } from "./codex-fixture";
import { reviewFixture } from "./codex-review-fixture";
import type { Tree } from "./tree";

const root = realpathSync(join(import.meta.dir, "../../../.."));
const ref = (id: string) => ({ source: { ...LOCAL_CODEX }, id });
const ok = (value: unknown) => ({ ok: true, value } as const);
const item = (turnId: string, item: Record<string, unknown>) => ({ turnId, item });
export const message = (text: string, phase = "final_answer") => ({ id: "final", type: "agentMessage", phase, text });
export const assessment = (verdict: string) => "No findings.\n\n## Overall assessment\n- verdict: " + verdict + "\n- Checked.";

export async function panelFixture(tree: Tree, full = false, original = "/original") {
  const cwd = realpathSync(tree.root);
  const file = join(cwd, "pickup.json");
  const base: Pickup = {
    schema: 2, mode: "review", outgoing: "author", cwd, original, root,
    revision: "candidate", spec: "checkout", head: "a".repeat(40), idleChildren: ["author-child"],
  };
  if (!reservePickup(file, base)) throw Error("fixture reservation failed");
  let input: unknown;
  const launch = await launchPickup({
    close() {},
    async request(method, params) {
      if (method === "thread/start") return ok({ cwd, ...nativeThread("owner", cwd) });
      if (method !== "turn/start") throw Error("unexpected launch call");
      input = params.input;
      return ok({ turn: { id: "review", status: "inProgress" } });
    },
  }, file, base, async () => ({ ok: true, value: true }));
  const receipt = pendingPickup(file);
  if (!launch.ok || !receipt) throw Error("fixture pickup failed");
  const pickup = { ...receipt, orientation: "review" };
  tree.write(".claude/agents/integration-architect.md", "Review the real seams.");
  return panelForPickup(pickup, input, full);
}

export function panelForPickup(pickup: Pickup, input: unknown, full = false) {
  const { cwd, successor: owner, orientation } = pickup;
  if (!owner || !orientation) throw Error("fixture must have an oriented reviewer");
  const seats: ReviewerSeat[] = [];
  const threads = new Map([[owner, nativeThread(owner, cwd)]]);
  const statuses = new Map([[owner, "completed"]]);
  const rows = new Map([[owner, [item(orientation, { id: "request", type: "userMessage", content: input })]]]);
  const verdicts = ["sound", "rethink", "fix-then-proceed", "sound", "sound"];
  for (const [index, role] of REVIEWERS.entries()) {
    const path = (index === 1 ? ".claude/" : "") + "agents/" + role + ".md";
    const seat: ReviewerSeat = { role, path };
    seats.push(seat);
    const id = "abcde"[index]!;
    if (!full && id === "e") continue;
    const turn = "turn-" + id;
    const instructions = "Review checkout totals for " + role;
    seat.delegate = { session: ref(id), turn, instructions };
    const child = nativeThread(id, cwd, owner);
    child.thread.forkedFromId = null;
    threads.set(id, child);
    statuses.set(id, "completed");
    const text = reviewerPrompt(pickup, seat, instructions);
    const entries = [item(turn, { id: "start", type: "userMessage", content: [{ type: "text", text }] })];
    if (full || id === "a") entries.push(item(turn, message(assessment(verdicts[index]!))));
    else if (id === "b") statuses.set(id, "failed");
    else if (id === "c") entries.push(item(turn, message(" ")));
    else {
      statuses.set(id, "interrupted");
      seat.delegate.timedOut = true;
    }
    rows.set(id, entries);
  }
  const calls: string[] = [];
  const reads: ReviewerReads = {
    source: { ...LOCAL_CODEX },
    async request(method, params) {
      const id = String(params.threadId);
      calls.push(method + " " + id);
      if (!threads.has(id)) throw Error("out of scope");
      if (method === "thread/read") return ok(threads.get(id));
      if (method === "thread/turns/list") {
        return ok({ data: [{ id: id === owner ? orientation : "turn-" + id, status: statuses.get(id) }], nextCursor: null });
      }
      if (method !== "thread/items/list") throw Error("unexpected read");
      const items = rows.get(id)!;
      const offset = Number(params.cursor ?? 0);
      return ok({ data: items.slice(offset, offset + 1), nextCursor: offset + 1 < items.length ? String(offset + 1) : null });
    },
  };
  const panel: ReviewPanel = { pickup, owner: ref(owner), author: ref(pickup.outgoing), seats };
  const text = full ? reviewFixture({ agents: [...REVIEWERS] }).replace("| failed |", "| rethink |")
    .replace("| empty |", "| fix-then-proceed |").replace("| timeout |", "| sound |").replace("| - | missing |", "| e | sound |")
    : reviewFixture();
  return { panel, seats, reads, threads, rows, statuses, calls, record: { path: "reviews/2026-12-11-checkout.md", text } };
}
