import { realpathSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { pinnedCardProblem } from "../../cards/intents";
import { cardDocPath, isCardId, sourceDocPath } from "../../cards/paths";
import { readSourceEntries } from "../../cards/read";
import { isRecord } from "../../core/frontmatter";
import { gitAt, gitCommonDir, type Git } from "../../core/git";
import { systemAsyncRunner, systemRunner } from "../../core/run";
import { loadSettings } from "../../playbook/settings";
import { gitRecordReadPort, readRecord } from "../../record/read";
import { readActor } from "../../sessions/session-doc";
import { inspectCandidate } from "./candidate";
import { codexIdentity, verifyCodexSession, type CodexEntryDeps } from "./entry";
import { clearQueue } from "./field-request-guard";
import { probeCodex } from "./probe";
import { connectReadOnly } from "./transport";

const unavailable = { ok: false, reason: "Cannot verify this Codex reader or card sources. Refresh the board before continuing." } as const;

function project(git: Git, cwd: string) {
  const top = git.out(["rev-parse", "--show-toplevel"]);
  const common = gitCommonDir(git);
  const origin = git.out(["remote", "get-url", "origin"]);
  const head = git.out(["rev-parse", "--verify", "HEAD"]);
  if (!top.ok || !common.ok || !head.ok || !origin.ok || !loadSettings(cwd).board.record || realpathSync(top.value) !== cwd) return;
  return { common: realpathSync(common.value), head: head.value, origin: origin.value };
}

export async function readCardSources(card: string, revision: string) {
  try {
    if (!isCardId(card)) return unavailable;
    const root = join(import.meta.dir, "../../../../..");
    const assets = inspectCandidate(root);
    if (!assets.ok) return unavailable;
    const deps: CodexEntryDeps = {
      env: process.env, assets: assets.value, runner: systemRunner, now: () => new Date().toISOString(),
      observe: request => probeCodex(request, { runner: systemAsyncRunner, connect: connectReadOnly, observedAt: new Date().toISOString() }),
    };
    const own = codexIdentity(revision, deps);
    if (!own.ok) return unavailable;
    const cwd = realpathSync(process.cwd());
    const git = gitAt(cwd, systemRunner);
    const initial = project(git, cwd);
    const session = await verifyCodexSession(cwd, own.value, deps);
    if (!initial || !session.ok || !isDeepStrictEqual(initial, project(git, cwd))) return unavailable;
    const port = gitRecordReadPort(git);
    if (!port) return unavailable;
    const record = readRecord(port, { fetch: true, now: new Date() });
    if (record.kind !== "read" || record.view.tip.kind !== "at") return unavailable;
    const { view } = record;
    const sha = record.view.tip.sha;
    const version = view.version(cardDocPath(card));
    if (!version || pinnedCardProblem(view, card, version, sha)) return unavailable;
    const sources = readSourceEntries(view, card).map(({ letter, doc }) => {
      const raw = view.doc(sourceDocPath(card, letter));
      if (!isRecord(raw) || doc.card !== card) throw Error("invalid source");
      const actor = readActor(raw.actor);
      if ("actor" in raw && !actor) throw Error("invalid source attribution");
      return { letter, source: doc, recordedBy: actor ?? null };
    });
    const fresh = await verifyCodexSession(cwd, own.value, deps);
    if (!fresh.ok || fresh.value.endpoint !== session.value.endpoint || !isDeepStrictEqual(initial, project(git, cwd))
      || !isDeepStrictEqual(assets, inspectCandidate(root))) return unavailable;
    const line = record.live ? "Published board sources at " + sha : "Cached board sources at " + sha + ". Refresh unavailable.";
    return { ok: true, value: { card, line, live: record.live, sha, ageMs: record.ageMs, pending: !clearQueue(initial.common), sources } } as const;
  } catch { return unavailable; }
}

if (import.meta.main) {
  const [flag, revision, action, group, card, ...extra] = Bun.argv.slice(2);
  const result = flag === "--revision" && revision && action === "card" && group === "sources" && card && !extra.length
    ? await readCardSources(card, revision) : unavailable;
  console.log(JSON.stringify(result));
  if (!result.ok) process.exitCode = 1;
}
