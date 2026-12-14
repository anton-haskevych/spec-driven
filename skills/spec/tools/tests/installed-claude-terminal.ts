import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { createExclusive } from "../claims/atomic-file";
import { isRecord } from "../core/frontmatter";
import { parseJson } from "../core/json";
import { systemRunner } from "../core/run";
import { terminalWord } from "../launch/request";
import { terminalPlan } from "../launch/terminal";
import { digest } from "../runtime/claude/interactive-witness";
import { inCheckout, shellQuote } from "../runtime/claude/launch";
import { readProofFile } from "../runtime/codex/launch-witness";
import { load } from "./installed-claude-file-stream";
import { launchScope, type LaunchScope } from "./installed-claude-launch-scope";
import { newWindow, placedAncestor, terminalLocation, terminalTrace } from "./installed-terminal-location";

export interface TerminalAdapter {
  sha256: string;
  send(argv: readonly string[]): "sent" | "unknown";
}

function inherited() {
  if (process.platform === "darwin") return terminalLocation(process.env, process.pid, systemRunner);
}

function script(root: string, sha256: string) {
  const path = join(root, "evidence/terminal-receiver.ts");
  const file = load(path, 64_000);
  if (/^[a-f0-9]{64}$/.test(sha256) && Bun.CryptoHasher.hash("sha256", file.text, "hex") === sha256)
    return { path, sha256, identity: file.id };
}

function route(setup: string[], scope: LaunchScope, path: string) {
  const { cwd, title, prompt } = scope.adapter;
  const ticket = Buffer.from(JSON.stringify(setup)).toString("base64url");
  const env = ["GIT_ALLOW_PROTOCOL", "GIT_CONFIG_GLOBAL", "GIT_CONFIG_NOSYSTEM", "GIT_AUTHOR_NAME",
    "GIT_AUTHOR_EMAIL", "GIT_COMMITTER_NAME", "GIT_COMMITTER_EMAIL"];
  const assignments = env.map(name => name + "=" + shellQuote(process.env[name]!));
  const command = [...assignments, shellQuote(process.execPath), shellQuote(path), ticket].join(" ");
  if (!terminalWord(command) || command.length > 16_384) return;
  const plan = terminalPlan(inCheckout(cwd, { title, prompt, command }), process.env);
  if (!plan.ok || plan.value.argv[0] !== "osascript") return;
  return ["/usr/bin/osascript", ...plan.value.argv.slice(1)];
}

export function physicalPlacement(setup: string[], adapter: TerminalAdapter) {
  const root = setup[4];
  const sender = inherited()?.location;
  if (!root || !sender || typeof adapter?.send !== "function") return;
  const loaded = script(root, adapter.sha256);
  if (!loaded) return;
  const file = join(root, "evidence/terminal-question.json");
  const trial = digest([setup, sender, loaded, process.env.CODEX_THREAD_ID]);
  const current = () => isDeepStrictEqual(inherited()?.location, sender)
    && isDeepStrictEqual(script(root, adapter.sha256), loaded);
  const issued = () => current() && readProofFile(file) === trial;
  return {
    issued,
    pin() { return current() && createExclusive(file, trial, crypto.randomUUID()); },
    send(scope: LaunchScope) {
      const argv = route(setup, scope, loaded.path);
      if (!argv || !issued()) return "unknown";
      const permit = { trial, sender, loaded, scope: digest(scope), route: digest(argv), issued: Math.floor(Date.now() / 1000) };
      if (!createExclusive(scope.receipt + ".placement", JSON.stringify(permit), crypto.randomUUID())) return "unknown";
      return adapter.send(Object.freeze(argv));
    },
    matches(scope: LaunchScope, peer: { pid: number; procStart: string }) {
      const record = readProofFile(scope.receipt + ".placed");
      const data = record && parseJson(record);
      if (!issued() || !isRecord(data) || !isRecord(data.receiver) || !isRecord(data.receiver.location)
        || !isRecord(data.receiver.child) || typeof data.receiver.child.pid !== "number"
        || typeof data.receiver.location.session !== "string") return false;
      const receiver = terminalTrace(sender.terminal, data.receiver.location.session, data.receiver.child.pid, systemRunner);
      const argv = route(setup, scope, loaded.path);
      const permit = readProofFile(scope.receipt + ".placement");
      const parsed = permit && parseJson(permit);
      return !!receiver && !!argv && isRecord(parsed) && typeof parsed.issued === "number" && Number.isSafeInteger(parsed.issued)
        && isDeepStrictEqual(parsed, { trial, sender, loaded, scope: digest(scope), route: digest(argv), issued: parsed.issued })
        && isDeepStrictEqual(data, { receiver, permit: digest(permit) }) && newWindow(sender, receiver, parsed.issued)
        && placedAncestor(peer, receiver, systemRunner);
    },
  };
}

export async function receivePlacedClaude(receive: (request: Readonly<LaunchScope["adapter"]>) => Promise<void>) {
  const receiver = inherited();
  const [, main, token] = Bun.argv;
  if (!receiver || !main || !token || Bun.argv.length !== 3 || process.env.CODEX_THREAD_ID || process.env.CLAUDE_CODE_SESSION_ID) return;
  const setup = parseJson(Buffer.from(token, "base64url").toString());
  if (!Array.isArray(setup) || !setup.every((v): v is string => typeof v === "string")
    || Buffer.from(JSON.stringify(setup)).toString("base64url") !== token) return;
  const scope = launchScope(setup);
  if (!scope || scope.adapter.cwd !== process.cwd() || readProofFile(scope.receipt + ".invited") !== digest(scope)) return;
  const permit = readProofFile(scope.receipt + ".placement");
  const data = permit && parseJson(permit);
  if (!isRecord(data) || !isRecord(data.sender) || !isRecord(data.loaded)
    || typeof data.sender.session !== "string" || typeof data.sender.tty !== "string" || typeof data.loaded.sha256 !== "string") return;
  const sender = { ...receiver.location, session: data.sender.session, tty: data.sender.tty };
  const loaded = script(scope.root, data.loaded.sha256);
  const trial = readProofFile(join(scope.root, "evidence/terminal-question.json"));
  const argv = route(setup, scope, main);
  if (!trial || !loaded || loaded.path !== main || Bun.main !== main || !argv
    || typeof data.issued !== "number" || !Number.isSafeInteger(data.issued) || !newWindow(sender, receiver, data.issued)
    || !isDeepStrictEqual(data, { trial, sender, loaded, scope: digest(scope), route: digest(argv), issued: data.issued })
    || !createExclusive(scope.receipt + ".placed", JSON.stringify({ receiver, permit: digest(permit) }), crypto.randomUUID())) return;
  await receive(Object.freeze(scope.adapter));
}
