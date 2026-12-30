import { giveUpWorker } from "../commands/crew/give-up-worker";
import type { CloudRun } from "../crew/rules/cloud-run";
import type { Worker } from "../crew/rules/crews";
import { bookkeeping } from "../hub/change";
import { cloudHost } from "../runtime/claude/cloud-host";
import { storeCloudTips } from "../sync/cloud-tips";
import { putClaim } from "./claims-in-hub";
import { crewInHub } from "./crew-in-hub";
import { claim } from "./factories";
import { fakeChanges, fakeRecord, fakeRecordReadPort, seedRecord } from "./fake-record";
import { valueOf } from "./hub-fixture";
import { joinedDocs, phaseDoc, task } from "./record-factories";


export const CLOUD = "cloud-1a2b3c4d";
const BRANCH = "cloud/alpha-1-1a2b3c4d";
export async function inCloud(cloud: Partial<CloudRun> = {}, log = "\x1ec1\x1fStart\x1f\x1fSpec-Session: cse_01Claude") {
  const f = await crewInHub(), told: string[] = [], { run: git } = f.deps.runner, { hub, project } = f.crews, origin = { tip: "c1", log };
  const replies: string[] = [];
  f.deps.hosts["claude-cloud"] = cloudHost({ terminal: async () => { throw Error("nobody is started here"); }, async run(argv) {
    told.push(argv[2] ?? "");
    if (told.length > 5) throw Error("duplicate send");
    const stderr = replies.shift();
    return stderr ? { code: 1, stderr, stdout: "" } : { code: 0, stdout: "Sent to cloud session.", stderr: "" };
  } });
  f.deps.runner.run = (argv, options) => {
    if (argv.join(" ") === "git remote get-url origin") return { code: 0, stdout: "/origin", stderr: "" };
    if (argv[1] === "rev-parse" && argv.at(-1) === "refs/remotes/origin/main^{commit}") return { code: 1, stdout: "", stderr: "" };
    if (argv[1] === "cat-file") return { code: 0, stdout: options?.stdin?.replaceAll("\n", " commit 10\n") ?? "", stderr: "" };
    const range = argv.at(-2);
    if (argv[1] !== "log" || !range?.startsWith("c0..")) return git(argv, options);
    const entries = origin.log.split("\x1e"), end = entries.findIndex(entry => entry.startsWith(range.slice(4) + "\x1f"));
    return { code: 0, stdout: entries.slice(0, end + 1).join("\x1e"), stderr: "" };
  };
  f.tree.write("lane/docs/specs/alpha/CLAUDE.md", "---\nstatus: active\n---\n");
  f.tree.write("lane/docs/specs/alpha/progress.md", "# Alpha\n");
  const record = fakeRecord();
  seedRecord(record, joinedDocs("alpha", ["1", "2"].map((id) => phaseDoc({ id, pr: "A", tasks: [1, 2].map((n) => task({ id: `${id}.${n}` })) }))));
  Object.assign(record, { fetchedAt: new Date(f.now()), tracking: record.tip });
  Object.assign(f.deps, { seams: { startSender: () => {}, recordPorts: () => ({ port: record, read: fakeRecordReadPort(record), changes: fakeChanges(record) }) } });
  const worker: Worker = { id: "1a2b3c4d-0000-4000-8000-000000000000", project, run: f.runs()[0]!.id, host: "claude", kind: "execute", spec: "alpha", target: "1", title: "alpha execute 1", madeAt: 1, sentAt: f.now(),
    state: "started", session: CLOUD, cwd: f.lane, branch: "feat/alpha-pr-a", cloud: { branch: BRANCH, session: "session_01Claude", base: "c0", carried: "c1", ...cloud } };
  f.add({ workers: [worker] });
  putClaim(hub, project, claim({ spec: "alpha", phase: "1", sessionId: CLOUD, workspace: f.lane }));
  const round = () => {
    const lease = valueOf(bookkeeping.takeLease(hub, "sync", "t", f.now(), 1000))!;
    valueOf(storeCloudTips(hub, project, [{ branch: BRANCH, tip: origin.tip }], f.now(), lease));
    valueOf(bookkeeping.giveBackLease(hub, lease));
    valueOf(bookkeeping.markRead(hub, project, { main: f.now() }));
  };
  round();
  const onPhase = () => f.workers().filter(({ target }) => target === "1");
  return { ...f, record, told, replies, origin, round, onPhase, row: () => f.workers().find(({ id }) => id === worker.id)!, giveUp: () => giveUpWorker(f.root, ["execute", "alpha", "1"], f.crews, f.deps) };
}
