import { readFoldersBehind } from "../sync/bring-up-to-date";
import { gitAt, gitCommonDir, stateDirIn } from "../core/git";
import { systemAsyncRunner, systemRunner } from "../core/run";
import { recordWorld, saveRecordChange } from "../plan/record-send";
import { answererOf } from "../questions/who";
import { guardedWrite } from "../runtime/write-guard";
import { openUpkeep } from "../sync/keep-current";
import { answerFromPage, type AnswerDeps } from "./answer";
import { admitPage, clearPageState, currentPage, type PageState } from "./process";
import { refresher, TICK_MS, type RefreshDeps } from "./refresh";
import { startPageServer, type PageServer } from "./server";

const PORTS_TRIED = 10;
// Somebody looks at it, so more often than a waiting session. Less than a tick, so that every tick may ask.
const ROUND_EVERY_MS = TICK_MS - 1_000;

// The detached server process. Answers carry no session id: they are the person's, not the session's that
// happened to start the server, so no session document is stamped.
export async function servePage(projectDir: string, port: number, version: string, buildModel: RefreshDeps["buildModel"], launch?: string): Promise<string> {
  const git = gitAt(projectDir, systemRunner);
  const common = gitCommonDir(git);
  if (!common.ok) return `page: ${common.reason}`;
  const stateDir = stateDirIn(common.value, "page");
  const token = launch ?? crypto.randomUUID();
  const refresh = pageRefresh(projectDir, buildModel);
  let state: PageState | undefined;
  const current = () => !!state && currentPage(stateDir, state);
  const answers = pageAnswers(projectDir, answererOf(git), current);
  let server: PageServer | undefined;
  const stop = () => {
    server?.stop();
    if (state) clearPageState(stateDir, state);
    process.exit(0);
  };
  for (let offset = 0; offset < PORTS_TRIED && !server; offset++) {
    server = await listen(port + offset, {
      version, token, current, refresher: refresh,
      answer: (body) => answerFromPage(body, answers),
      tickMs: TICK_MS,
      onIdle: () => { if (state) stop(); },
    });
  }
  if (!server) return `page: ports ${port}-${port + PORTS_TRIED - 1} are all taken`;
  const candidate = { pid: process.pid, port: server.port, version, token };
  try {
    if (!await admitPage(stateDir, candidate, launch !== undefined)) return "page: server startup was not confirmed";
    state = candidate;
  } finally { if (!state) server.stop(); }
  process.on("SIGTERM", stop);
  process.on("SIGINT", stop);
  await server.cycle();
  return `page: serving ${server.url}`;
}

function pageRefresh(projectDir: string, buildModel: RefreshDeps["buildModel"]) {
  // Without a hub or an origin the page still loads the board once a minute.
  const upkeep = openUpkeep(projectDir, systemRunner, systemAsyncRunner);
  return refresher({
    async news() {
      if (!upkeep.ok) return undefined;
      await upkeep.value.current({ every: ROUND_EVERY_MS });
      return String(upkeep.value.news());
    },
    // No command passes here, and the board shows what the process behind it found.
    buildModel() { readFoldersBehind(projectDir, { runner: systemRunner }, Date.now()); return buildModel(); },
    now: Date.now,
  });
}

function pageAnswers(projectDir: string, by: string, current: () => boolean): AnswerDeps {
  const phaseDeps = { runner: systemRunner, env: process.env, now: () => new Date() };
  return {
    by, now: phaseDeps.now,
    async send(intent, plan) {
      const result = await guardedWrite(async () => {
        const world = recordWorld(projectDir, phaseDeps);
        if (!current()) return { kind: "refused" as const, reason: "This page server is no longer current. Reopen the board." };
        return saveRecordChange(world, "answer", intent, plan);
      });
      return result.ok ? result.value : { kind: "refused", reason: result.reason };
    },
  };
}

async function listen(port: number, deps: Omit<Parameters<typeof startPageServer>[0], "port">): Promise<PageServer | undefined> {
  try {
    return await startPageServer({ ...deps, port });
  } catch (cause) {
    if (cause instanceof Error && "code" in cause && cause.code === "EADDRINUSE") return undefined;
    throw cause;
  }
}
