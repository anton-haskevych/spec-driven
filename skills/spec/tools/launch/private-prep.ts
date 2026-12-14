import { existsSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { readClaimDocuments } from "../claims/read-documents";
import { claimsDir } from "../claims/store";
import { parseFrontmatter } from "../core/frontmatter";
import { gitAt, runnerName } from "../core/git";
import { isOffered, ownerOf } from "../core/people";
import type { Runner } from "../core/run";
import { readSpecMeta } from "../core/spec-meta";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import type { InteractiveNative } from "../runtime/codex/interactive-port";
import { pendingPickup, pickupFile, serializePilotWrite } from "../runtime/codex/pickup-state";
import { cleanBase, ideaPaths } from "../runtime/codex/planning-entry-local";
import { localRunner } from "../runtime/codex/planning-publication-git";
import { publishedSpinOff } from "../runtime/codex/planning-spin-off";
import { observePrep, sendPrep } from "../runtime/codex/prep-delivery";
import { reservedPrep, reservePrep, type PrepPin } from "../runtime/codex/prep-reservation";
import { socketInstance } from "../runtime/codex/writer-instance";
import { sameSource } from "../runtime/identity";
import { verifyPilotWorkspace } from "../runtime/pilot-workspace";
import { planningRefusal } from "../runtime/planning";
import type { SessionRef, SessionSnapshot } from "../runtime/sessions";
import type { WriterInstallation } from "../runtime/writer-contract";
import { prepDestination } from "./continuation-entry";
import { inspectLaunchInstallation } from "./managed-terminal";
import { checkoutPath, launchRequest } from "./request";
import { selectInstallation } from "./routing";

interface Capture {
  binding: string;
  parent: string;
  request: string;
  question?: string;
  answer?: string;
}

export interface PrivatePrepPorts {
  kind: "prep";
  cwd: string;
  original: string;
  own: SessionRef;
  endpoint: string;
  runner: Runner;
  installation: WriterInstallation;
  native: InteractiveNative;
  capture(): Capture;
  snapshot(): Promise<SessionSnapshot>;
}

const blocked = { ok: false, status: "blocked", reason: "Verify the parent request, published seed, owner and free prep checkout." } as const;
const pending = { ok: false, status: "pending", acknowledged: false,
  reason: "Preserve both prep reservations. Reconcile the original author without launching again." } as const;
export type PrepResponse = typeof blocked | typeof pending
  | { ok: true; value: { kind: "question"; finalAnswer: string } | NonNullable<Awaited<ReturnType<typeof observePrep>>> };

function parse(argv: readonly string[]) {
  if (!Array.isArray(argv) || argv.some(word => typeof word !== "string")) return;
  const stage = argv[0] === "reply" || argv[0] === "reconcile" ? argv[0] : "question";
  const args = stage === "question" ? argv : argv.slice(1);
  const [command, mode, spec, option, host] = args;
  if (command !== "launch" || mode !== "prep" || !spec || spec.length > 255 || !launchRequest([mode, spec]).ok
    || !(args.length === 3 || (args.length === 5 && option === "--host" && host === "codex"))) return;
  return { stage, spec, host, text: args.join(" ") };
}

type Request = NonNullable<ReturnType<typeof parse>>;

function sourceFor(ports: PrivatePrepPorts, spec: string, runner: Runner) {
  const { cwd, original } = ports;
  if (![cwd, original].every(path => checkoutPath(path) && realpathSync(path) === path)
    || !verifyPilotWorkspace(cwd, original, runner).ok || pendingPickup(pickupFile(cwd, runner))
    || planningRefusal({ cwd, legacyProjectDir: original }, { kind: "local-pilot", mode: "prep", spec }, runner)) return;
  const scope = { cwd, original, spec };
  const git = gitAt(cwd, runner);
  const claims = claimsDir(git);
  const stored = claims.ok && readClaimDocuments(claims.value);
  if (!stored || !stored.ok || stored.value.length) return;
  const seed = publishedSpinOff(scope, runner);
  const { source, originKey, from, sender, material, stub } = seed;
  if (seed.publishedBrief || sender !== ports.own.id || !cleanBase(git, scope, source)
    || Object.values(ideaPaths(spec)).some(path => existsSync(join(cwd, path)))) return;
  const parent = git.out(["cat-file", "blob", source + ":docs/specs/" + from + "/CLAUDE.md"]);
  const me = runnerName(gitAt(original, runner));
  if (!parent.ok || !me.ok) return;
  const guide = parseFrontmatter(parent.value);
  if (guide.kind !== "ok" || ![guide.data, stub].every(data => isOffered(ownerOf(readSpecMeta(data)), me.value))) return;
  const branches = [original, cwd].map(path => gitAt(path, runner).out(["symbolic-ref", "HEAD"]));
  if (!branches.every(b => b.ok)) return;
  return { source, originKey, from, material, me: me.value, branches };
}

function prepare(ports: PrivatePrepPorts, request: Request, runner: Runner) {
  const { cwd, original, endpoint } = ports;
  const sender = structuredClone(ports.own);
  const capture = structuredClone(ports.capture());
  const { spec, host, text } = request;
  if (ports.kind !== "prep" || !ports.native || ports.native.env.CODEX_HOME || !sameSource(sender.source, LOCAL_CODEX)
    || !capture.binding.trim() || capture.request !== text) return;
  const candidate = inspectLaunchInstallation(ports.installation);
  if (!candidate.ok) return;
  const selected = selectInstallation({ session: sender, installations: [candidate.value] }, host);
  if (!selected.ok) return;
  const installation = selected.value;
  const data = sourceFor(ports, spec, runner);
  if (!data || capture.parent !== data.from) return;
  const { source, originKey, material } = data;
  const { root, revision } = installation;
  const context = { cwd, original, spec, source, originKey, root, revision, endpoint, sender };
  const digest = JSON.stringify([context, text, capture.binding, installation, data, socketInstance(endpoint)]);
  const approval = Bun.CryptoHasher.hash("sha256", digest, "hex");
  const pin: PrepPin = { ...context, approval };
  const answer = "Approve prep " + approval.slice(0, 16);
  const question = [text + " in a fresh Codex session at " + cwd, "Source " + source, material,
    "Keep prep and creation together. To launch, reply exactly with `" + answer + "`."].join("\n\n");
  return { pin, question, installation, capture, approved: capture.question === question && capture.answer === answer };
}

type Prepared = NonNullable<ReturnType<typeof prepare>>;

async function dispatch(ports: PrivatePrepPorts, request: Request, prepared: Prepared, runner: Runner): Promise<PrepResponse> {
  const { pin, installation, capture } = prepared;
  const { original: cwd, sender: own } = pin;
  const valid = () => isDeepStrictEqual(capture, ports.capture()) && isDeepStrictEqual(own, ports.own)
    && ports.endpoint === pin.endpoint && ports.original === cwd && ports.cwd === pin.cwd;
  async function ready(root?: SessionRef) {
    const snapshot = await ports.snapshot();
    if (snapshot.sessions.some(s => realpathSync(s.cwd) !== s.cwd)) return false;
    return valid() && prepDestination({ cwd, own, installation }, pin.cwd, snapshot, root)
      && isDeepStrictEqual(prepared, prepare(ports, request, runner));
  }
  const saved = reservedPrep(pin, runner);
  if (saved && request.stage !== "reconcile") return pending;
  if (request.stage === "question") return await ready()
    ? { ok: true, value: { kind: "question", finalAnswer: prepared.question } } : blocked;
  if (!prepared.approved || !valid()) return blocked;
  if (request.stage === "reply" && !await ready()) return blocked;
  const attempt = request.stage === "reply" ? reservePrep(pin, runner) : saved;
  if (!attempt) return pending;
  const verify = () => valid() && isDeepStrictEqual(attempt, reservedPrep(pin, runner))
    ? { ok: true, value: true } as const : pending;
  const delivery = { attempt, installation, native: ports.native, runner, ready, verify };
  if (request.stage === "reply" && !await sendPrep(delivery)) return pending;
  const result = await observePrep(delivery);
  return result ? { ok: true, value: result } : pending;
}

export async function privatePrepRequest(argv: readonly string[], ports: PrivatePrepPorts): Promise<PrepResponse> {
  const request = parse(argv);
  if (!request) return blocked;
  const runner = localRunner(ports.runner);
  try {
    const prepared = prepare(ports, request, runner);
    if (!prepared) return request.stage === "reconcile" ? pending : blocked;
    if (request.stage === "question") return await dispatch(ports, request, prepared, runner);
    let response: PrepResponse = pending;
    const held = await serializePilotWrite(pickupFile(ports.cwd, runner), async () => {
      response = await dispatch(ports, request, prepared, runner);
      return { ok: true, value: "checked" };
    });
    return held.ok ? response : pending;
  } catch { return request.stage === "question" ? blocked : pending; }
}
