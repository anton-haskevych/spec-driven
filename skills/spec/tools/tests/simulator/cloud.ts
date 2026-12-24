import { digest } from "../../core/digest";
import { sendThrough } from "../../runtime/gated-send";
import { cloudId } from "../../runtime/identity";
import type { Worker } from "../../crew/rules/crews";
import { admit } from "../../crew/rules/slots";
import { arrived } from "../../crew/rules/worker-life";
import { BASE, laneOf } from "./cloud-world";
import type { Computer } from "./computer";
import type { HostWorld, SeenHost, Session } from "./fake-hosts";
import { folderOf, PROJECT, titleOf } from "./plan";
import type { Process } from "./processes";

// Claude's cloud as this computer sees it. It says nothing about anybody, and nobody may ask it before a story put a worker
// there.
export function cloudFor(self: Process, sessions: readonly Session[], { kill, reached }: Pick<HostWorld, "kill" | "reached">): SeenHost {
  const silent = { kind: "unknown", reason: "nothing was pushed" } as const;
  const asked = async (what: string) => {
    if (!sessions.some(({ host }) => host === "claude-cloud")) throw Error(`the cloud was asked to ${what}, and nobody works there`);
    return self.outside(`${what} in the cloud`);
  };
  return {
    name: "claude-cloud",
    async start() { await asked("start"); return { kind: "not-started", reason: "no story starts one like this" }; },
    async find() { await asked("find"); return silent; },
    async list(known) { await asked("list"); return known.map(({ id }) => ({ id, facts: { runtime: "claude-cloud", pushes: { unread: "nothing was pushed" } } })); },
    async send({ id }, { text, resume }, gate) {
      const luck = await asked("send"), itself = sessions.find((each) => each.id === id);
      if (luck === "refused" || !itself) return { kind: "not-delivered", reason: "nobody reads it" };
      const sent = await sendThrough(gate, { resume, turns: "", boundary: "", input: digest(text) }, () => {
        if (luck !== "dies") itself.told.push(text);
        if (luck !== "dies") return Promise.resolve();
        kill(self.id);
        return new Promise<void>(() => {});
      });
      if ("refused" in sent) return { kind: "not-delivered", reason: sent.refused };
      await sent.reply;
      return luck === "good" ? { kind: "delivered" } : { kind: "uncertain", reason: "no answer" };
    },
    async findSend({ id }, { input }) {
      if (await asked("findSend") !== "good") return silent;
      if (sessions.find((each) => each.id === id)?.told.some((text) => digest(text) === input)) return { kind: "found" };
      reached("a message was lost and said again");
      return { kind: "absent" };
    },
  };
}

// A cloud worker as its launch leaves it: admitted, with its claim, and started. `until` stops the launch before that, as if
// its process died there.
export function workerInTheCloud(computer: Omit<Computer, "tick">, crew: string, target: string, { until = "started" }: { until?: "claimed" | "started" } = {}) {
  const { store, hosts, plan, take, now, claimFor, runOf } = computer;
  const run = runOf(crew.replace("crew-", "")), spec = run.spec!, work = { kind: "execute", spec, target } as const, title = titleOf({ spec, id: target });
  const id = `${target}${spec === "alpha" ? "a" : "b"}2b3c4d-${target}`, session = cloudId(id), cwd = folderOf(plan, work);
  const admitted = take((crews) => admit(crews, run.overseer!, { id, project: PROJECT, run: run.id, host: "claude", title, sender: "a process that died", previous: undefined, cloud: true, ...work }, now()));
  if (admitted.kind !== "admitted") throw Error(`not admitted: ${admitted.reason}`);
  const save = (change: (worker: Worker) => Worker) =>
    store.change((crews) => ({ ok: true, value: { ...crews, workers: crews.workers.map((worker) => worker.id === id ? change(worker) : worker) } }));
  const itself: Session = { id: session, host: "claude-cloud", title, cwd, life: until === "started" ? "working" : "died", told: [], turns: 1, createdAt: now(), changedAt: now() };
  hosts.sessions.push(itself);
  save((worker) => ({ ...worker, cwd, branch: laneOf(plan.find((phase) => phase.spec === spec && phase.id === target)!), cloud: { ...worker.cloud!, base: BASE } }));
  if (!claimFor(itself, plan.find((phase) => phase.spec === spec && phase.id === target)!)) throw Error("not claimed");
  if (until === "started") save((worker) => arrived({ ...worker, state: "uncertain", sentAt: now() }, { id: "session_01Claude" }));
  return { id, session, itself, row: () => store.read().workers.find((worker) => worker.id === id), isClaimed: () => store.read().claims.some((claim) => claim.session === session) };
}
