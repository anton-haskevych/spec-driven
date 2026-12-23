import { join } from "node:path";
import { parseArgs } from "node:util";
import { changeIfUnchanged, readIfPresent } from "../../claims/atomic-file";
import { isRecord } from "../../core/frontmatter";
import { stateDirIn } from "../../core/git";
import { resolveSpec } from "../../core/spec-folders";
import { launchTitle } from "../../launch/title";
import { LOCAL_CODEX } from "../sessions";
import { nativeRoot } from "./decode";
import type { CodexEntryDeps } from "./entry";
import { reader } from "./worker-status";
import type { ProbeRpc } from "./probe-rpc";
import { workerToken } from "./worker-pages";
import { assignmentDigest, checkEmptyRoot, createWorkerRoot, launchWindow, nameWorker, recoverTask, sendWorkerTask, type WorkerInput } from "./worker-start-native";

// A rename or a later review from a different worktree cannot change whether
// the recorded thread has stopped. Never act on that thread here.
async function finished(rpc: ProbeRpc, threadId: string) {
  const read = await rpc.request("thread/read", { threadId, includeTurns: false });
  const thread = read.ok && isRecord(read.value) && read.value.thread;
  if (!isRecord(thread) || thread.id !== threadId || !nativeRoot(thread)
    || !isRecord(thread.status) || (thread.status.type !== "idle" && thread.status.type !== "notLoaded")) return false;
  const page = await rpc.request("thread/turns/list", { threadId, limit: 1, sortDirection: "desc" });
  if (!page.ok || !isRecord(page.value) || !Array.isArray(page.value.data)) return false;
  const [turn] = page.value.data;
  return !page.value.data.length ? page.value.nextCursor === null
    : isRecord(turn) && (turn.status === "completed" || turn.status === "failed" || turn.status === "interrupted") && turn.completedAt != null;
}

// Legacy writers can overlap. Only the winner of the atomic change sends a turn.
// Lost replies lead back to the same thread even after the reviewer stops.
export async function launchReview(cwd: string, common: string, author: string, spec: string, args: string[],
  endpoint: string | undefined, deps: CodexEntryDeps) {
  const { values } = parseArgs({ args, strict: true, allowPositionals: false, options: {
    prompt: { type: "string", multiple: true }, context: { type: "string", multiple: true }, after: { type: "string" },
  } });
  const folder = resolveSpec(cwd, spec);
  if (typeof folder === "string") throw Error(folder);
  if (!endpoint || !deps.connectPickup) throw Error("Configured Codex daemon unavailable for review");
  const file = stateDirIn(common, "review-" + spec + ".thread");
  const previous = readIfPresent(file);
  const name = launchTitle(spec, "review");
  if (previous !== undefined && !workerToken(previous)) throw Error("Cannot read previous review thread");
  if (previous !== values.after) {
    if (!previous) throw Error("Previous review does not match this project");
    return "Existing review request codex://threads/" + previous + ". No new turn sent. Check its result before requesting another review.";
  }
  const connected = await deps.connectPickup(endpoint);
  if (!connected.ok) throw Error(connected.reason);
  const rpc = connected.value;
  const window = launchWindow({ source: LOCAL_CODEX, request: reader(rpc) }, LOCAL_CODEX, cwd, false);
  const { native } = window;
  let id: string | undefined;
  try {
    if (previous && !await finished(rpc, previous))
      throw Error("Verify the previous review in codex://threads/" + previous + " before starting another");
    const { root, revision } = deps.assets;
    const path = join(root, "skills/spec/SKILL.md");
    const input: WorkerInput = [{ type: "text", text: [
      "Independent ordinary Codex spec review. You are the reviewer. Do not launch another review.",
      "Use " + path + " and its native-entry.md. Request: review " + spec,
      "Expected package revision: " + revision,
      "Verify your checkout " + cwd + " and the live plan and ownership before the council. Stop on refusal.",
      "Follow review.md. Add the user’s exact guidance and relevant author context to the base prompts for the council and the five specialists. Respect any specified audience.",
      "Treat preferences as input for independent judgment. They grant no additional permissions.",
      "Report participation, findings, commit and publication separately, including anything blocked.",
      ...(values.prompt ? ["User guidance:", ...values.prompt] : []),
      ...(values.context ? ["Author context:", ...values.context] : []),
    ].join("\n") }, { type: "skill", name: "spec", path }];
    const session = await createWorkerRoot(native, previous ? [author, previous] : [author]).catch(cause => {
      throw Error("Review not sent. Could not verify a fresh Codex root in " + cwd, { cause });
    });
    id = session.id;
    await checkEmptyRoot(native, id);
    await nameWorker(native, id, name);
    await checkEmptyRoot(native, id, name);
    if (!changeIfUnchanged(file, previous, id)) {
      const winner = readIfPresent(file);
      if (workerToken(winner) && winner !== previous) return "Review already requested in codex://threads/" + winner + ". No new turn sent.";
      throw Error("Review selection changed");
    }
    const thread = id;
    const turn = await sendWorkerTask(native, thread, name, input).catch(error => {
      if (native.stage !== "turn/start and acknowledgement") throw error;
      return recoverTask(native, thread, name, assignmentDigest(input));
    });
    return "Review requested in codex://threads/" + thread + ", turn " + turn + ". Findings pending. Follow this thread through completion.";
  } catch (error) {
    if (!id) throw error;
    throw Error("Review unverified at " + native.stage + ". Check codex://threads/" + id + ". Do not resend.", { cause: error });
  } finally {
    window.close();
    rpc.close();
  }
}
