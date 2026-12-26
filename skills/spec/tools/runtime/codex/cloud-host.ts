import { digest } from "../../core/digest";
import { sendThrough } from "../gated-send";
import type { CloudNative, KnownWorker } from "../worker-host";
import { cloudTurns, openCloud, threadId, type OpenCloud } from "./cloud-turn";

const instructions = [
  "Verify this is the assigned Codex Cloud environment. Locate the repository and verify its origin and the exact assigned branch and base before writing.",
  "Use the original task in this thread as the brief. Leave the Spec-Session value empty. End this turn after pushing a parked question.",
  "Use Co-Authored-By: Codex <noreply@openai.com> for attribution.",
].join("\n");

export function codexCloudHost(open: OpenCloud = openCloud, environment?: string): CloudNative {
  const turns = cloudTurns(open);
  const interrupt = ({ id, cloudTurn }: KnownWorker) => threadId(id) && turns.interrupt(id, cloudTurn)
    ? "interrupt requested, remote stop unconfirmed" : "no attached Codex Cloud turn, remote stop unconfirmed";
  const bound = (home?: string): CloudNative => ({
    forHome: bound,
    name: "codex-cloud", session: threadId, reference: id => `Codex Cloud codex://threads/${id}?hostId=durable`, instructions,
    usage: { label: "Codex Cloud", read: () => undefined, line: () => "Codex Cloud usage unknown" },
    async start({ title, cwd, prompt }, gate, receipt, approval) {
      const key = crypto.randomUUID();
      const argv = ["codex", "exec", "--cloud", "--json", ...(environment !== undefined ? ["--env", environment] : []), "-"];
      const sent = await sendThrough(gate, { title, cwd, cloudTurn: key }, () => turns.submit({ key, receipt, approval, home }, argv, prompt, cwd));
      if ("refused" in sent) return { kind: "not-started", reason: sent.refused };
      const result = await sent.reply;
      if (result.kind === "accepted") return { kind: "started", worker: { id: result.id } };
      return { kind: result.kind === "refused" ? "not-started" : "uncertain", reason: result.reason };
    },
    async send(worker, { text, resume, stop }, gate, approval) {
      const expected = threadId(worker.id);
      if (!expected) return { kind: "not-delivered", reason: "no verified Codex Cloud thread" };
      const attempt = { resume, turns: "", boundary: "", input: digest(text) };
      if (stop) {
        const sent = await sendThrough(gate, attempt, async () => interrupt(worker));
        return { kind: "not-delivered", reason: "refused" in sent ? sent.refused : await sent.reply };
      }
      if (!resume) return { kind: "not-delivered", reason: "Codex Cloud requires an authorized continuation" };
      const key = crypto.randomUUID();
      const argv = ["codex", "exec", "resume", "--cloud", "--json", expected, "-"];
      const sent = await sendThrough(gate, { ...attempt, cloudTurn: key }, () => turns.submit({ key, expected, approval, home }, argv, text));
      if ("refused" in sent) return { kind: "not-delivered", reason: sent.refused };
      const result = await sent.reply;
      if (result.kind === "accepted") return { kind: "delivered", turn: key };
      return { kind: result.kind === "refused" ? "not-delivered" : result.kind, reason: result.reason };
    },
    stop: async worker => ({ ok: false, reason: interrupt(worker) }),
  });
  return bound();
}
