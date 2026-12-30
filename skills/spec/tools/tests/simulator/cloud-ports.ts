import { whyCommitsStay } from "../../publish/branch-rules";
import type { Brought } from "../../crew/actions/deliver-cloud";
import type { CarryPorts } from "../../crew/actions/carry-cloud";
import type { MessagePorts } from "../../crew/actions/message";
import type { CrewStore } from "../../crew/actions/worker-row";
import type { Worker } from "../../crew/rules/crews";
import { phaseDoc, task } from "../record-factories";
import { laneOf, tasksOf, type CloudWorld } from "./cloud-world";
import type { Process, Processes } from "./processes";

interface Around { cloud: CloudWorld; jobs: Processes; store: CrewStore; reached: Set<string>; workers: MessagePorts & Pick<CarryPorts, "measure"> }

const NO_ANSWER = "origin didn't answer";
const waits: Brought = { kind: "waits", reason: NO_ANSWER };

// What one process can do for cloud workers. Everything that leaves the computer can fail, and the process can die there.
export function cloudPorts(self: Process, { cloud, jobs, store, reached, workers }: Around): CarryPorts {
  const { plan, turns, branches, violations } = cloud;
  const lane = (worker: Worker) => laneOf(cloud.phaseOf(worker));
  // The gate of every push asks this: somebody else can have the phase by now.
  const isOut = ({ id }: Worker) => store.read().workers.some((worker) => worker.id === id && ["uncertain", "started"].includes(worker.state));
  const trouble = (worker: Worker, tip: string) => { const { wrong } = cloud.lineOf(worker); return wrong?.tip === tip ? wrong.what : undefined; };
  const phases = ({ spec }: Worker, published = false) => {
    const ticks = cloud.ticks();
    return plan.filter(phase => phase.spec === spec).map(phase => phaseDoc({
      id: phase.id,
      tasks: tasksOf(phase).map(id => task({
        id,
        done: cloud.isDone(phase, id) && !(published && ticks.some(t => t.at === "here" && t.spec === spec && t.task === id)),
      })),
    }));
  };
  return {
    ...workers,
    takeTurn({ id }) {
      const holder = turns.get(id);
      if (holder !== undefined) reached.add(jobs.isGone(holder) ? "a process died while it carried" : "two ticks wanted the same worker");
      if (holder !== undefined && !jobs.isGone(holder)) return undefined;
      turns.set(id, self.id);
      return { giveBack: () => void turns.delete(id) };
    },
    async readBranches(rows) {
      if (rows.length) cloud.observations.push(rows.map(worker => worker.id));
      const online = !rows.length || await self.outside("read the worker branches") === "good";
      if (online) for (const row of rows) { const line = cloud.lineOf(row); line.read = { last: line.last }; }
      return new Map(rows.map(worker => {
        const tip = branches.get(worker.cloud!.branch) ?? worker.cloud?.delivered;
        const commits = tip ? cloud.sight.commits(worker, tip) : { ok: true, value: [] } as const;
        return [worker.id, online && commits.ok && !cloud.unreadable.has(worker.cloud!.branch) ? { ok: true, value: { commits: commits.value, ...(tip !== undefined && { tip }) } }
          : { ok: false, reason: NO_ANSWER }];
      }));
    },
    phases,
    publishedPhases: worker => phases(worker, true),
    async land(worker, tip) {
      const luck = await self.outside(`land ${worker.title}`);
      if (luck === "refused" || !isOut(worker)) return waits;
      const there = branches.get(lane(worker))!;
      const branch = lane(worker), pull = cloud.pulls.get(branch);
      if ((cloud.isInReview || whyCommitsStay({ branch, isYours: true, ...(pull && { pull }) })) && !cloud.has(there, tip)) return { kind: "waits", reason: "its PR is in review" };
      if (cloud.has(there, tip)) {
        if (worker.cloud?.carried !== tip) reached.add("a landing was found done");
        return { kind: "done" };
      }
      if (!cloud.has(tip, there)) return { kind: "back", about: "moved", text: `${lane(worker)} moved` };
      if (trouble(worker, tip) === "key") return { kind: "back", about: "key", text: `${tip} has a key` };
      branches.set(lane(worker), tip);
      return luck === "good" ? { kind: "done" } : waits;
    },
    async tick(worker, { id, sha }) {
      if (await self.outside(`tick ${id}`) === "refused") return "the hub is busy";
      if (!cloud.has(branches.get(lane(worker))!, sha)) violations.push(`${id} was ticked with ${sha}, which is not on its branch`);
      cloud.tick({ spec: worker.spec, phase: worker.target, task: id, sha, by: worker.session!, at: "here" });
      return undefined;
    },
    askApproval: async () => undefined,
    passGates: async () => undefined,
    lastRound: cloud.lastRound,
    isResting: () => cloud.limitIsUsedUp,
    questionNow: cloud.questions.now,
    isOnBoard: (worker) => !cloud.phaseOf(worker).done,
    async askOnBoard({ spec, target, session, title }, { question, at }) {
      const luck = await self.outside(`ask for ${title}`);
      if (luck === "refused") return "the hub is busy";
      cloud.questions.put({ spec, phase: target, by: session!, at, text: question });
      reached.add("a question is on the board");
      return luck === "good" ? undefined : "no answer";
    },
    async deliver(worker, tip) {
      const shared = cloud.shared.has(worker.spec), destination = shared ? "feat/" + worker.spec : lane(worker);
      if (cloud.snapshots.has(tip) && cloud.has(branches.get(destination)!, tip)) {
        reached.add("a lost delivery reply was verified");
        return { kind: "done" };
      }
      const other = cloud.delivering.get(worker.id);
      if (other !== undefined && !jobs.isGone(other)) violations.push(`${worker.title} was delivered by two processes at once`);
      cloud.delivering.set(worker.id, self.id);
      const luck = await self.outside(`deliver ${worker.title}`);
      cloud.delivering.delete(worker.id);
      const wrong = trouble(worker, tip);
      if (luck === "refused" || !isOut(worker)) return waits;
      if (wrong === "conflict" || wrong === "doctor") return { kind: "back", about: wrong, text: `${wrong} at ${tip}` };
      if (!cloud.has(branches.get(lane(worker))!, tip)) violations.push(`${tip} was delivered and is not on its branch`);
      if (shared && !cloud.has(branches.get(destination)!, tip)) {
        const head = branches.get(destination);
        if (head && !cloud.has(tip, head)) return { kind: "back", about: "moved", text: destination + " moved" };
        cloud.sharedPushes.push(tip);
        branches.set(destination, tip);
      }
      if (cloud.delivered.has(`${worker.id} ${tip}`)) violations.push("duplicate delivery");
      cloud.snapshots.add(tip);
      cloud.writes.push({ worker: worker.id, tip, destination });
      return luck === "good" ? { kind: "done" } : waits;
    },
    leaveQuestion: cloud.questions.leave,
    noteNow: ({ spec, target }) => { const text = cloud.notes.get(`${spec} ${target}`); return { basedOn: { note: text ?? "none", tip: "" }, ...(text !== undefined && { text }) }; },
    tellDisplaced: () => {},
    async note({ spec, target, cloud: run }, { text, basedOn }) {
      if (await self.outside(`note on ${spec} ${target}`) === "refused") return "the hub is busy";
      if (text.includes(run!.branch)) reached.add("the last commits stayed on their own branch");
      const now = cloud.notes.get(`${spec} ${target}`) ?? "none";
      if (now !== text && now !== basedOn?.note) return void violations.push(`the note of ${spec} ${target} was written after one that nobody looked at`);
      if (text.split(`origin/${run!.branch},`).length > 2) violations.push(`the note of ${spec} ${target} names one branch twice`);
      cloud.notes.set(`${spec} ${target}`, text);
      return undefined;
    },
    // "refused": the board turns one down, and whoever waits for it can't tell that from one that arrived.
    async sendSaved({ session, title }) {
      const luck = await self.outside(`send what was saved for ${title}`);
      if (luck === "answer lost") return "1 saved change is not on the board yet";
      if (luck === "refused" && cloud.questions.drop(session!)) reached.add("the board did not keep a question");
      cloud.questions.sent(session!);
      const own = cloud.ticks().filter((tick) => tick.by === session && tick.at === "here");
      if (luck === "refused" && own[0]) {
        reached.add("the board did not keep a tick");
        cloud.drop(own[0]);
      }
      for (const tick of cloud.ticks()) if (tick.by === session) tick.at = "origin";
      return undefined;
    },
    ask(worker, text) {
      reached.add("a person was asked");
      return { ok: true, value: cloud.questions.askCrew(worker, text) };
    },
    report: () => {},
    async removeBranch({ cloud: run }, at) {
      const reply = await self.outside(`remove ${run!.branch}`);
      if (reply === "refused") return { ok: false, reason: NO_ANSWER };
      if (branches.get(run!.branch) === at) branches.delete(run!.branch);
      if (reply !== "good" || branches.has(run!.branch)) return { ok: false, reason: NO_ANSWER };
      return { ok: true, value: undefined };
    },
  };
}
