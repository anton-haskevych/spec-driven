import { expect } from "bun:test";
import { readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { changeIfUnchanged } from "../claims/atomic-file";
import type { Runner } from "../core/run";
import { interactiveFile, reserveInteractiveLaunch, type PendingInteractiveLaunch } from "../launch/managed-terminal-state";
import type { inspectNumberedPair } from "../launch/numbered-pair-recovery";
import type { PairObservation, PairProof } from "../launch/numbered-pair-status";
import { launchTitle } from "../launch/title";
import { launchPrompt } from "../runtime/codex/launch";
import { withWorkspaceLease } from "../workspaces/coordination";
import { nativeThread } from "./codex-fixture";

type Attempt = PairObservation["attempts"][number];
type Setup = {
  proof: PairProof;
  home: string;
  runner: Runner;
  replies: Record<string, unknown>;
  loaded: string[];
  read(): ReturnType<typeof inspectNumberedPair>;
  approval: { text: string };
};

export async function checkReceiverRestart({ proof, runner, home, replies, loaded, read, approval }: Setup) {
  const { cwd, actor, sender, preflight, targets, decisions } = proof;
  const state = join(cwd, ".git/spec-board");
  const fixture = join(home, "paired-observation.json");
  const held = { kind: "held", dispatch: false } as const;
  const save = (...attempts: Attempt[]) => {
    const current: PairObservation = { actor, cwd, sender, preflight, attempts, capacity: { limit: 2, other: 0 } };
    writeFileSync(fixture, JSON.stringify(current));
  };
  async function reserve(i: 0 | 1): Promise<Attempt> {
    const { target } = targets[i];
    const result = await withWorkspaceLease(cwd, runner, async verify => reserveInteractiveLaunch(state, target, verify));
    if (!result.ok) throw Error(result.reason);
    return { launch: { id: result.value.id, schemaVersion: 1, target }, decision: decisions[i]! };
  }
  const peers = new Map<string, ReturnType<typeof root>>();
  function root({ target, id }: PendingInteractiveLaunch) {
    const content = [{ type: "text", text: launchPrompt(target) }, { type: "skill", name: "spec", path: target.installation.skill }];
    const turns = [{ id: "first-" + id, status: "inProgress", items: [{ type: "userMessage", id: "input-" + id, content }] }];
    return { ...nativeThread("peer-" + id, target.cwd).thread, ephemeral: false, threadSource: null,
      status: { type: "active", activeFlags: [] }, name: launchTitle(target.spec, target.mode, target.phase), turns };
  }
  const thread = replies["thread/read"];
  const page = replies["thread/turns/list"];
  if (typeof thread !== "function" || typeof page !== "function") throw Error("missing fixture readers");
  replies["thread/read"] = (input: { threadId: string }) =>
    peers.has(input.threadId) ? { thread: peers.get(input.threadId) } : thread(input);
  replies["thread/turns/list"] = (input: { threadId: string }) =>
    peers.has(input.threadId) ? { data: peers.get(input.threadId)!.turns, nextCursor: null } : page(input);
  function observed(attempt: Attempt) {
    const { launch: sent, decision } = attempt;
    const peer = root(sent);
    peers.set(peer.id, peer);
    loaded.push(peer.id);
    const observed = { ref: { source: actor.source, id: peer.id }, firstTurn: peer.turns[0]!.id };
    const launch = { ...sent, observed };
    const file = interactiveFile(state, launch.target.branch);
    const before = readFileSync(file, "utf8");
    expect(JSON.parse(before)).toEqual(sent);
    expect(changeIfUnchanged(file, before, JSON.stringify(launch))).toBeTrue();
    const claim = Bun.CryptoHasher.hash("sha256", sent.id, "hex");
    return { launch, decision, witness: { launch, decision, sender, claim } };
  }

  const first = await reserve(0);
  expect(await read()).toEqual(held);
  const reserved = interactiveFile(state, first.launch.target.branch);
  const pinned = readFileSync(reserved, "utf8");
  const replacement = { ...first, launch: { ...first.launch, id: crypto.randomUUID() } };
  expect(changeIfUnchanged(reserved, pinned, JSON.stringify(replacement.launch))).toBeTrue();
  save(replacement);
  expect(await read()).toEqual(held);
  expect(changeIfUnchanged(reserved, JSON.stringify(replacement.launch), pinned)).toBeTrue();
  save(first);
  const pending = { kind: "reconcile", number: targets[0].number, id: first.launch.id, dispatch: false } as const;
  expect(await read()).toEqual(pending);
  const one = observed(first);
  save(one);
  expect(await read()).toEqual({ kind: "observed", verified: 1, dispatch: false });
  const second = await reserve(1);
  save(one, second);
  expect(await read()).toEqual({ ...pending, number: targets[1].number, id: second.launch.id });
  const missing = interactiveFile(state, second.launch.target.branch);
  renameSync(missing, join(home, "missing"));
  save(one);
  expect(await read()).toEqual(held);
  renameSync(join(home, "missing"), missing);
  const two = observed(second);
  save(one, two);
  const success = { kind: "observed", verified: 2, dispatch: false } as const;
  expect(await read()).toEqual(success);
  rmSync(fixture);
  expect(await read()).toEqual(held);
  save({ ...one, witness: { ...one.witness, claim: "0".repeat(64) } }, two);
  expect(await read()).toEqual(held);
  save(one, two);
  const item = peers.get(one.launch.observed.ref.id)!.turns[0]!.items[0]!;
  const id = item.id;
  item.id = "substitute";
  expect(await read()).toEqual(held);
  item.id = id;
  const answer = approval.text;
  approval.text = "Yes, launch another";
  expect(await read()).toEqual(held);
  approval.text = answer;
  expect(await read()).toEqual(success);
}
