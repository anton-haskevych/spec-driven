import type { RecordedLaunch } from "../crew/machine-participants";
import { LOCAL_CODEX } from "../runtime/sessions";
import type { OwnedWorker, WorkerReservation } from "../crew/worker-ownership";

// The shape of a real project on December 21: 40 launch rows in its run files, 38 with no job and no
// reservation left. Ids, specs and paths are invented.
export const REPOSITORY = "/work/shop/.git";
const at = "2026-12-01T10:00:00-08:00";
const row = (id: string, run: string, title: string): RecordedLaunch => ({ id, title, at, run, repository: REPOSITORY });

const thread = (n: number) => "01a2956f-0000-7000-8000-00000000000" + n;
export const RESERVED_RUNNING = thread(1), RESERVED_UNFINISHED = thread(2), OLD_THREAD = thread(3);
export const ROW_ONLY_RUNNING = "f0000001";

function reserved(id: string, run: string, target: WorkerReservation["target"], slot: number): OwnedWorker {
  return { state: "owned", handle: { session: { id, source: LOCAL_CODEX }, turn: "turn", reservation: {
    repository: REPOSITORY, run, generation: "g", launchKey: "key-" + slot, slot, target, machine: "mac", user: "me", source: LOCAL_CODEX,
    cwd: "/trees/" + target.spec, revision: "sha256:" + "a".repeat(64),
    checkout: { branch: "feat/" + target.spec, head: "a".repeat(40), hold: false } } } };
}

export const workers = [
  reserved(RESERVED_RUNNING, "run-catalog.md", { kind: "execute", spec: "catalog", id: "7a" }, 1),
  reserved(RESERVED_UNFINISHED, "run-toolchain.md", { kind: "babysit", spec: "toolchain", id: "default" }, 2),
];

const orphans = Array.from({ length: 36 }, (_, i) => {
  const spec = "old-" + (i % 12);
  return row("a" + String(i).padStart(7, "0"), i % 3 ? "run-" + spec + ".md" : "run.md", spec + " execute " + (i % 5 + 1));
});

export const launches = [
  row("codex-" + RESERVED_RUNNING, "run-catalog.md", "catalog execute 7a"),
  row("codex-" + RESERVED_UNFINISHED, "run-toolchain.md", "toolchain babysit default"),
  row("codex-" + OLD_THREAD, "run.md", "invoices execute 4"),
  row(ROW_ONLY_RUNNING, "run.md", "payouts execute 2"),
  ...orphans,
];
