import { parseArgs } from "node:util";
import type { Result } from "../../core/result";
import { runAction } from "../../core/run-action";
import { rotate, type RotatePorts } from "../../crew/actions/rotate";
import type { CrewDeps } from "../../crew/deps";
import { chatsOf } from "../../crew/overseer/instruction-store";
import { rotationRow } from "../../crew/overseer/rotation-store";
import { crewOn, workersOfRun, type ProjectCrews } from "../../crew/project-crews";
import { occupies, type CrewRun } from "../../crew/rules/crews";
import { beginRotation, counts, openRotation, type Rotation } from "../../crew/rules/rotation";
import { strangerRefusal } from "../../crew/rules/takeover";
import { overseerStart } from "../../crew/start-request";
import { asksBeforeItsFirstStep, livenessOfStarted } from "../../crew/worker-liveness";
import { lookAt, workerPorts } from "../../crew/worker-ports";
import { overseerTitle, SPEC_NAME } from "../../launch/title";
import { systemClock, type PollClock } from "../../pr/babysit/poll";
import { appOf } from "../../runtime/identity";
import { ownSessionId } from "../../sessions/own";
import { canonicalPath } from "../../workspaces/list";
import { workerWorld } from "./crew-workers";

// `crew rotate`: the crew goes on in a fresh chat. It runs in the background until that chat took over, and until then
// nothing changes for the crew. Whoever runs it again goes on from the row.

export const ROTATE_USAGE = "crew rotate [--spec <spec>]";

const LOOK_EVERY_MS = 5_000;

interface Rotating {
  root: string;
  crews: ProjectCrews;
  deps: CrewDeps;
  by: string;
  run: CrewRun;
  // Of the chat that starts the next one. Only the process that begins a rotation has read them.
  permissions?: string;
}

export async function rotateCrew(root: string, args: readonly string[], crews: ProjectCrews, deps: CrewDeps, clock: PollClock = systemClock): Promise<string> {
  const flags = parse(args);
  if (!flags) return `usage: ${ROTATE_USAGE}`;
  const by = ownSessionId(deps.env) ?? "", all = crews.store.read(), run = crewOn(all, crews, flags.spec);
  const refused = strangerRefusal(run, by);
  if (!run || refused) {
    const done = run && all.rotations.findLast((each) => each.run === run.id && each.byOverseer === by && each.stage === "done");
    return done ? moved({ root, crews, deps, by, run }, done) : `crew rotate: ${refused}`;
  }
  const rotating = { root, crews, deps, by, run };
  const left = openRotation(all, run);
  const joined = left && await lookOnce(rotating, left);
  // What an earlier command left unfinished and nobody can use any more doesn't count as this try.
  if (joined && joined.stage !== "cancelled") return waitForIt(rotating, joined, clock);
  const begun = await begin(rotating);
  return begun.ok ? waitForIt({ ...rotating, permissions: begun.value.permissions }, begun.value.rotation, clock) : `crew rotate: ${begun.reason}. ${stillHere(run)}`;
}

async function waitForIt(rotating: Rotating, begun: Rotation, clock: PollClock): Promise<string> {
  const { crews, run, by } = rotating;
  for (let rotation = begun; ; await clock.sleep(LOOK_EVERY_MS)) {
    rotation = await lookOnce(rotating, rotation);
    const refused = strangerRefusal(crews.store.read().runs.find(({ id }) => id === run.id), by);
    if (rotation.stage === "done") return moved(rotating, rotation);
    if (refused) return `crew rotate: ${refused}. The chat "${rotation.title}" can't take it over any more`;
    if (rotation.stage === "cancelled") return `${await failed(rotating, rotation)} ${stillHere(run)}`;
  }
}

// As far as it gets now. From the moment a rotation is cancelled its chat is refused, so it doesn't matter who stops it, or
// whether that works. One that waits for a person's answer stays, so that they can give it.
async function lookOnce(rotating: Rotating, { id }: Rotation): Promise<Rotation> {
  const { crews: { store } } = rotating, row = rotationRow(store, id);
  await runAction(row, rotate(portsOf(rotating)));
  const rotation = row.read();
  if (!rotation) throw Error("the rotation is gone from the hub. Run crew rotate again");
  if (rotation.stage === "cancelled" && !await waitsForAnswer(rotating, rotation)) await stop(rotating, rotation);
  return rotation;
}

async function waitsForAnswer({ deps, by }: Rotating, { session, title }: Rotation): Promise<boolean> {
  return session !== undefined && asksBeforeItsFirstStep(await lookAt(deps, deps.hosts[appOf(by)], { id: session, title }));
}

async function stop({ deps, by }: Rotating, { session, title }: Rotation): Promise<void> {
  if (session !== undefined) await deps.hosts[appOf(by)].stop({ id: session, title });
}

async function begin({ crews, deps, by, run }: Rotating): Promise<Result<{ rotation: Rotation; permissions: string }>> {
  // Before anything is saved. The next chat gets what this one has, never a guess.
  const permissions = await deps.chatOf(by, run.home).permissions(by), chats = chatsOf(crews.hub, run.id);
  if (!permissions.ok) return { ok: false, reason: `what this chat may do can't be read (${permissions.reason}), so no other one was started` };
  if (!chats.ok) return chats;
  const { me } = workerPorts(workerWorld(crews, deps));
  const wanted = { id: crypto.randomUUID(), run: run.id, by, sender: me, overseers: chats.value.length, titled: (n: number) => overseerTitle(run.spec, n) };
  const begun = crews.store.change((all) => beginRotation(all, wanted, deps.now().getTime()));
  if (!begun.ok) return begun;
  const rotation = openRotation(begun.value, run);
  return rotation ? { ok: true, value: { rotation, permissions: permissions.value } } : { ok: false, reason: "somebody else changed this crew meanwhile" };
}

function portsOf({ root, crews, deps, by, run, permissions }: Rotating): RotatePorts {
  const { isGone, me } = workerPorts(workerWorld(crews, deps)), app = appOf(by), host = deps.hosts[app];
  const now = () => deps.now().getTime();
  const seen = async ({ session, title, start }: Rotation & { session: string }) => {
    const reading = await lookAt(deps, host, { id: session, title });
    const stoppedAt = asksBeforeItsFirstStep(reading) ? "a question before its first step" : reading.waitingFor && `a question for a person: ${reading.waitingFor}`;
    return { liveness: livenessOfStarted(reading, start?.sentAt === undefined ? undefined : Date.parse(start.sentAt), now()), ...(stoppedAt && { stoppedAt }) };
  };
  return {
    me, isGone, host, now,
    counts: (rotation) => counts(rotation, crews.store.read().runs.find(({ id }) => id === rotation.run)),
    async request({ title }) {
      if (permissions === undefined) return { ok: false, reason: "nobody knows any more what the new chat may do" };
      return { ok: true, value: overseerStart({ runtime: app, cwd: canonicalPath(root), title, permissions, ...(run.spec !== undefined && { spec: run.spec }) }) };
    },
    // A session that seems to have ended is looked at twice, because its files are not all written at once.
    look: async (rotation) => { const first = await seen(rotation); return first.liveness.kind === "ended" ? seen(rotation) : first; },
  };
}

const named = ({ spec }: CrewRun) => spec === undefined ? "board's crew" : `${spec} crew`;
const stillHere = (run: CrewRun) => `I'm still running the ${named(run)}. Next: go on as before. Nothing changed for its workers`;

function moved({ crews, deps, run }: Rotating, { title, session = "" }: Rotation): string {
  const working = workersOfRun(crews.store.read(), run).filter(occupies).length;
  const name = named(run);
  return [`${name[0]?.toUpperCase()}${name.slice(1)}: moved to a new chat, "${title}". ${working === 1 ? "1 worker" : `${working} workers`} running. Open it: ${deps.chatOf(session).show(session)}`,
    "You no longer run this crew. Tell the user the line above and stop"].join("\n");
}

async function failed(rotating: Rotating, rotation: Rotation): Promise<string> {
  const { title, session, why } = rotation;
  if (session === undefined) return `The new chat "${title}" didn't start: ${why}.`;
  if (await waitsForAnswer(rotating, rotation)) return `The new chat "${title}" can't take the crew over any more: ${why}. Tell the user: Open it with ${rotating.deps.chatOf(session).show(session)} and answer, then run crew rotate again.`;
  return `The new chat "${title}" was stopped: ${why}. It can't take the crew over any more.`;
}

function parse(args: readonly string[]): { spec?: string } | undefined {
  try {
    const { spec } = parseArgs({ args: [...args], options: { spec: { type: "string" } }, strict: true }).values;
    return spec !== undefined && !SPEC_NAME.test(spec) ? undefined : { ...(spec !== undefined && { spec }) };
  } catch {
    return undefined;
  }
}
