import { gitAt, gitCommonDir, stateDirIn } from "../core/git";
import { systemAsyncRunner, systemRunner } from "../core/run";
import { loadSettings } from "../playbook/settings";
import { recordWorld, sendRecordIntent } from "../plan/record-send";
import { answererOf } from "../questions/who";
import { fetchRecordTip } from "../record/ref";
import { legacyEffect } from "../runtime/legacy-writer";
import { defaultClaudeHome } from "../sessions/live";
import { answerFromPage, type AnswerDeps } from "./answer";
import { loadPageModel } from "./load";
import { admitPage, clearPageState, currentPage, type PageState } from "./process";
import { refresher, TICK_MS } from "./refresh";
import { startPageServer, type PageServer } from "./server";

const PORTS_TRIED = 10;
const TIP_TIMEOUT_MS = 4_000;

// The detached server process. Answers carry no session id: they are the person's, not the session's that
// happened to start the server, so no session document is stamped.
export async function servePage(projectDir: string, port: number, version: string, launch?: string): Promise<string> {
  const git = gitAt(projectDir, systemRunner);
  const common = gitCommonDir(git);
  if (!common.ok) return `page: ${common.reason}`;
  const stateDir = stateDirIn(common.value, "page");
  const token = launch ?? crypto.randomUUID();
  const refresh = pageRefresh(projectDir);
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

function pageRefresh(projectDir: string) {
  const git = gitAt(projectDir, systemRunner);
  const boardOn = loadSettings(projectDir).board.record;
  const runners = { runner: systemRunner, asyncRunner: systemAsyncRunner, claudeHome: defaultClaudeHome() };
  return refresher({
    readTip: () => {
      const tip = boardOn ? fetchRecordTip(git, TIP_TIMEOUT_MS) : undefined;
      return tip?.kind === "at" ? tip.sha : undefined;
    },
    buildModel: () => loadPageModel(projectDir, runners, new Date()),
    now: Date.now,
  });
}

function pageAnswers(projectDir: string, by: string, current: () => boolean): AnswerDeps {
  const env = { ...process.env, CLAUDE_CODE_SESSION_ID: undefined };
  const phaseDeps = { runner: systemRunner, env, now: () => new Date() };
  return {
    by, now: phaseDeps.now,
    async send(intent, plan) {
      const result = await legacyEffect(projectDir, systemRunner, async () => {
        const world = recordWorld(projectDir, phaseDeps);
        if (!current()) return { kind: "refused" as const, reason: "This page server is no longer current. Reopen the board." };
        return sendRecordIntent(world, "answer", intent, plan);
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
