import { digest } from "../../core/digest";
import { sendThrough } from "../../runtime/gated-send";
import { cloudId } from "../../runtime/identity";
import type { Worker } from "../../crew/rules/crews";
import { admit } from "../../crew/rules/slots";
import { arrived } from "../../crew/rules/worker-life";
import { BASE, laneOf } from "./cloud-world";
import type { Computer } from "./computer";
import type { WorkerHost } from "../../runtime/worker-host";
import type { HostWorld, Session } from "./fake-hosts";
import { folderOf, PROJECT, titleOf } from "./plan";
import type { Process } from "./processes";

const bodyOf = (text: string) => text.replace(/^Message \d+\n\n(Message [\d, ]+ may never .*\n\n)?/, "");

// Claude's cloud as this computer sees it: it takes a start or a message and says nothing about anybody. What became of them
// is read from what they pushed (crew/cloud-observer.ts). Nobody may ask it before somebody wanted a worker there.
export function cloudFor(self: Process, sessions: Session[], { kill, reached, now, cloud, runs }: Pick<HostWorld, "kill" | "reached" | "now" | "cloud" | "runs">): WorkerHost {
  const { rows, violations, attempts } = cloud();
  const asked = async (what: string) => {
    if (!rows().length) throw Error(`the cloud was asked to ${what}, and nobody works there`);
    return self.outside(`${what} in the cloud`);
  };
  const dies = () => {
    kill(self.id);
    return new Promise<void>(() => {});
  };
  const notHere = async () => { throw Error("only its branch can tell"); };
  return {
    name: "claude-cloud", find: notHere, list: notHere, findSend: notHere, lastWords: notHere, conversation: notHere, stop: notHere,
    async start({ title, cwd }, gate) {
      const luck = await asked(`start ${title}`);
      if (luck === "refused" || cloud().refusesStarts) return { kind: "not-started", reason: "Claude's cloud is not there" };
      const sent = await sendThrough(gate, { title, cwd }, () => {
        if (luck === "dies") return dies();
        const row = rows().find((worker) => worker.title === title && worker.state === "uncertain")!;
        violations.push(...cloud().wrongToStart(row), ...cloud().wrongToFill(row, runs()));
        if (row.cloud?.filled) reached("a crew sent a phase to the cloud by itself");
        const id = row.session!;
        if (cloud().machines.setupFails) cloud().stuck.add(id);
        if (luck === "good" || !cloud().losesStarts) sessions.push({ id, host: "claude-cloud", title, cwd: row.cwd!, life: "working", told: [], turns: 1, claimedIn: 1, createdAt: now(), changedAt: now() });
        return Promise.resolve();
      });
      if ("refused" in sent) return { kind: "not-started", reason: sent.refused };
      await sent.reply;
      return luck === "good" ? { kind: "started", worker: { id: "session_01Claude" } } : { kind: "uncertain", reason: "no answer" };
    },
    // It goes by Claude's id, and all of them have the same here. Its title says who is meant.
    async send({ title }, { text, resume }, gate) {
      const luck = await asked("send"), itself = sessions.find(({ id }) => id === rows().findLast((row) => row.title === title && row.state === "started")?.session);
      if (luck === "refused" || !itself) return { kind: "not-delivered", reason: "nobody reads it" };
      const sent = await sendThrough(gate, { resume, turns: "", boundary: "", input: digest(text) }, () => {
        if (attempts.has(bodyOf(text))) reached(/^Your crew overseer[^\n]*\nThe answer/.test(bodyOf(text)) ? "an answer was sent again" : "a message was lost and said again");
        attempts.add(bodyOf(text));
        if (luck === "dies") return dies();
        if (cloud().losesNext) cloud().losesNext = false;
        else itself.told.push(text);
        return Promise.resolve();
      });
      if ("refused" in sent) return { kind: "not-delivered", reason: sent.refused };
      await sent.reply;
      return luck === "good" ? { kind: "delivered", turn: "sent" } : { kind: "uncertain", reason: "no answer" };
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
  computer.cloud.branches.set(`cloud/${spec}-${target}-${session.slice("cloud-".length)}`, BASE);
  save((worker) => ({ ...worker, cwd, branch: laneOf(plan.find((phase) => phase.spec === spec && phase.id === target)!), cloud: { ...worker.cloud!, base: BASE } }));
  if (!claimFor(itself, plan.find((phase) => phase.spec === spec && phase.id === target)!)) throw Error("not claimed");
  if (until === "started") save((worker) => arrived({ ...worker, state: "uncertain", sentAt: now() }, { id: "session_01Claude" }));
  return { id, session, itself, row: () => store.read().workers.find((worker) => worker.id === id), isClaimed: () => store.read().claims.some((claim) => claim.session === session) };
}
