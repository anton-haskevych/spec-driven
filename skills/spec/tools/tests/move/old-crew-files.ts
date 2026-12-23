import { digest } from "../../core/digest";
import type { OldFiles } from "../../crew/move/old-crews";

// Copied from the crew folders of two real projects on December 23, 2026, with other names, ids and folders.

const CLAUDE = { runtime: "claude", key: "claude-code" }, CODEX = { runtime: "codex", key: "configured-local-daemon" };
const MACHINE = "Mac.local";

export interface Row {
  launchKey: string;
  run: string;
  spec: string;
  id: string;
  cwd?: string;
  kind?: "execute" | "babysit";
  host?: "claude" | "codex";
  dispatchedAt?: string;
  checkout?: Record<string, unknown>;
}

export function reservation(repository: string, { launchKey, run, spec, id, kind = "execute", host = "claude", cwd = `/trees/${spec}-${id}`, dispatchedAt, checkout }: Row) {
  return {
    target: { kind, spec, id }, ...(dispatchedAt && { dispatchedAt }), machine: MACHINE, user: "anton", source: host === "claude" ? CLAUDE : CODEX, cwd,
    revision: "sha256:" + "f".repeat(64), repository, run, generation: "a".repeat(64), slot: 1, launchKey,
    launcher: { host: MACHINE, pid: 77929, group: 77925, started: "Wed Dec 23 10:42:37 2026", peers: ["77925:Wed Dec 23 10:42:37 2026"], nonce: "ecd2ce62-fdfe-4f67-b7db-abeec390426d", instance: ["1", "2", "3", "4"], launchKey },
    ...(checkout && { checkout: { branch: "feat/" + spec, head: "c".repeat(40), hold: false, ...checkout } }),
  };
}
type Reservation = ReturnType<typeof reservation>;

// A Claude worker stayed "outcome-unknown" for its whole life, also after its session was known.
export const claudeRow = (row: Reservation, session: string) => ({ state: "outcome-unknown", reservation: row, backgroundId: session.slice(0, 8), session: { source: CLAUDE, id: session } });
export const codexRow = (row: Reservation, thread: string, turn: string) => ({ state: "owned", handle: { session: { id: thread, source: CODEX }, turn, reservation: row } });
export const codexStart = (row: Reservation, thread: string, inputDigest: string) => ({ state: "outcome-unknown", reservation: row, session: { id: thread, source: CODEX }, inputDigest });

export const closedFile = (row: Reservation, session: string, facts: { at: string; ownCommits?: number; doneTasks?: string[] }) => {
  const { launchKey, target, run, cwd, source } = row;
  return [`briefs/launch-released-${digest(session)}-${launchKey}.json`,
    JSON.stringify({ schemaVersion: 1, launchKey, target, run, cwd, source, session, backgroundId: session.slice(0, 8), startHead: "a".repeat(40), endHead: "b".repeat(40), ...facts })] as const;
};

export function pickupFile({ repository, run, generation, launchKey, source, target, cwd, checkout }: Reservation, kind = "") {
  return "briefs/pickup-" + digest([repository, run, generation, launchKey, source, target, cwd, checkout?.branch, checkout?.head, (checkout as { progress?: string } | undefined)?.progress]) + kind;
}

export interface Note { spec: string; overseer: string; state?: string; more?: string[]; launched?: string[]; questions?: string[]; stoodDown?: string[]; log?: string[]; startsByItself?: boolean; rest?: string }

export const runNote = ({ spec, overseer, state = "running", more = [], launched = [], questions = [], stoodDown = [], log = [], startsByItself = true, rest = "" }: Note) => [
  "---", `spec: ${spec}`, `overseer: ${overseer}`, "runner: anton", "started: 2026-12-22T22:51:25-08:00", `state: ${state}`, "workers: 3", "babysitters: 2", "cli: 2.1.357", ...more, "---", "",
  "## Launched", ...launched, "", "## Questions", ...questions, "", "## Stood down", ...stoodDown, "", "## Log", ...log, "", ...startsByItself ? ["## Delegated successor", '{"version":2,"stage":"routine"}', ""] : [], rest].join("\n");

export const oldFiles = (commonDir: string, workers: readonly unknown[], files: Record<string, string>, at: number): OldFiles => ({
  project: "crm", commonDir, at,
  files: new Map(Object.entries({ ...(workers.length && { "reservations.json": JSON.stringify({ schemaVersion: 1, workers }) }), ...files })),
});
