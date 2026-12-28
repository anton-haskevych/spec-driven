import type { Env } from "../core/env";
import { gitAt } from "../core/git";
import type { Runner } from "../core/run";
import { change } from "../hub/change";
import { inHub, read, type Hub } from "../hub/open";
import { jobsIn } from "../publish/doc-queue";
import { requireValue } from "../publish/save-scope";
import type { CapturedDocs } from "../publish/scoped-docs";
import { appOf } from "../runtime/identity";
import type { RuntimeId } from "../runtime/sessions";
import type { StartIdentity } from "../runtime/worker-host";
import { ownSessionId } from "../sessions/own";
import { wakeDocuments } from "../sync/start-documents";

type Kind = "launch" | "crew" | "worker";
interface Request {
  kind: Kind;
  root: string;
  args: readonly string[];
  env: Env;
  host: RuntimeId;
  run?: string;
}

export interface WaitingStart {
  project: string;
  id: string;
  spec: string;
  request: Request;
  identity?: StartIdentity;
  versions: { capture: CapturedDocs; landed: string | null }[];
}

const KEPT = [
  "CLAUDE_CODE_SESSION_ID",
  "CODEX_THREAD_ID",
  "TERM_PROGRAM",
  "TMUX",
  "ITERM_PROFILE",
  "KITTY_WINDOW_ID",
  "KITTY_LISTEN_ON",
  "ORCA_CLI_COMMAND",
  "SHELL",
  "SPEC_LAUNCH_MODEL",
  "SPEC_LAUNCH_EFFORT",
];

export function localReviewMatches(project: string, spec: string, cwd: string, runner: Runner) {
  const saves = requireValue(inHub(hub => read(hub, db => jobsIn(db, project, spec).filter(row => !row.landed))));
  if (!saves.length || saves.some(row => row.held)) return false;
  return !versionProblem(
    saves.map(({ capture }) => ({ capture, landed: capture.source })),
    cwd,
    runner,
  );
}

export function deferStart(project: string, spec: string, env: Env, asked: Omit<Request, "host" | "env">) {
  const owner = ownSessionId(env);
  const saved = requireValue(
    inHub(hub =>
      change(hub, db => {
        const savedRequest = JSON.stringify({ ...asked, host: owner && appOf(owner), env: Object.fromEntries(KEPT.map(key => [key, env[key]])) });
        if (db.query("SELECT 1 FROM document_starts WHERE project=? AND spec=? AND request=? AND result IS NULL").get(project, spec, savedRequest))
          return { ok: true, value: true, events: "bookkeeping" };
        const saves = jobsIn(db, project, spec)
          .filter(row => !row.landed)
          .map(row => row.id);
        if (!saves.length) return { ok: true, value: false, events: "bookkeeping" };
        if (!owner) return { ok: false, reason: "cannot identify who requested this start" };
        const id = Bun.CryptoHasher.hash("sha256", JSON.stringify([project, saves, savedRequest]), "hex");
        db.run("INSERT OR IGNORE INTO document_starts(id,project,spec,saves,request) VALUES (?,?,?,?,?)", [id, project, spec, JSON.stringify(saves), savedRequest]);
        return { ok: true, value: true, events: "bookkeeping" };
      }),
    ),
  );
  if (!saved) return;
  wakeDocuments(project);
  return spec + " saved on this computer. Your requested start is waiting for publication.";
}

export function waitingStarts(hub: Hub, project: string): WaitingStart[] {
  return requireValue(
    read(hub, db => {
      const rows = db
        .query<{ id: string; spec: string; request: string; saves: string; identity: string | null }, [string]>(
          "SELECT * FROM document_starts WHERE project=? AND result IS NULL",
        )
        .all(project);
      return rows.map(({ id, spec, request, saves, identity }) => {
        const versions = (JSON.parse(saves) as string[]).map(key => {
          const version = db.query<{ capture: string; landed: string | null }, [string]>("SELECT capture,landed FROM document_saves WHERE id=?").get(key);
          if (!version) throw Error("missing document save " + key);
          return { capture: JSON.parse(version.capture) as CapturedDocs, landed: version.landed };
        });
        const saved = identity && JSON.parse(identity);
        return {
          id,
          project,
          spec,
          request: JSON.parse(request),
          versions,
          ...(saved && { identity: { ...saved, ...(saved.others && { others: new Set(saved.others) }) } }),
        };
      });
    }),
  );
}

export function rememberIssue(hub: Hub, id: string, identity: StartIdentity) {
  return requireValue(
    change(hub, db => ({
      ok: true,
      events: "bookkeeping",
      value: !!db.run(
        "UPDATE document_starts SET identity=? WHERE id=? AND identity IS NULL AND result IS NULL AND NOT EXISTS (SELECT 1 FROM document_saves s WHERE s.project=document_starts.project AND s.spec=document_starts.spec AND s.landed IS NULL)",
        [JSON.stringify({ ...identity, others: identity.others && [...identity.others] }), id],
      ).changes,
    })),
  );
}

export function startResult(hub: Hub, id: string, reason: string, done = false) {
  requireValue(
    change(hub, db => {
      db.run("UPDATE document_starts SET result=?, reason=? WHERE id=? AND result IS NULL", [done ? reason : null, done ? null : reason, id]);
      return { ok: true, events: "bookkeeping", value: undefined };
    }),
  );
}

export function versionProblem(versions: WaitingStart["versions"], cwd: string, runner: Runner, ref = "HEAD") {
  const git = gitAt(cwd, runner);
  const wanted = new Map<string, string>();
  for (const { capture, landed } of versions) {
    if (!landed) return "waiting for publication";
    for (const path of [capture.folder, ...capture.also]) wanted.set(path, landed);
  }
  for (const [sha, entries] of Map.groupBy(wanted, ([, sha]) => sha)) {
    const paths = entries.map(([path]) => path);
    if (git.run(["--literal-pathspecs", "diff", "--quiet", sha, ref, "--", ...paths]).code !== 0) return "placed checkout lacks the published documents";
    if (ref !== "HEAD") continue;
    const status = git.run(["--literal-pathspecs", "status", "--porcelain", "-z", "--", ...paths]);
    if (status.code || status.stdout) return "placed documents have local edits or cannot be verified";
  }
}
