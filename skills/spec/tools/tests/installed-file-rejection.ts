import { expect } from "bun:test";
import { existsSync, readFileSync, readdirSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { decodeRemoteClaimDocument } from "../claims/remote-documents";
import { claimRef } from "../claims/remote-payload";
import type { runCoordinationRequest } from "../runtime/codex/coordination-request";
import { claimPath } from "./claims-managed-fixture";
import type { WorkingCopy } from "./git-repo";

type Response = Extract<Awaited<ReturnType<typeof runCoordinationRequest>>, { ok: true }>["value"];
type Trial = {
  pilot: WorkingCopy; qa: string; branch: string; docs: "main" | "branch"; note: string; question: string;
  remote(...args: string[]): string;
  invoke(args: string[], expected?: number): Promise<Response | undefined>;
  turn(text: string, skill: string): void;
  reply(question: string, text: string): void;
};

export function rejectFeature(origin: string) {
  const stop = join(origin, "reject-feature");
  writeFileSync(stop, "reject");
  writeFileSync(join(origin, "hooks/pre-receive"), `#!/bin/sh
decline=0
while read old new ref; do
  case "$ref" in
    refs/heads/*) echo "$old $new $ref" >> attempts ;;
  esac
  if [ "$ref" = refs/heads/feat/alpha ] && [ -f reject-feature ]; then decline=1; fi
done
exit "$decline"
`, { mode: 0o755, flag: "wx" });
  return () => unlinkSync(stop);
}

export async function rejectedFilePush({ pilot, qa, branch, docs, remote, invoke, turn, reply, question, note }: Trial) {
  const origin = join(qa, "origin.git");
  const allow = rejectFeature(origin);
  const handoff = ["handoff", "alpha", "1"];
  const confirm = ["reply", ...handoff];
  const before = remote("show-ref");
  const head = pilot.git("rev-parse", "HEAD");
  const main = remote("rev-parse", "main");
  const feature = remote("rev-parse", branch);
  const ref = "refs/heads/" + branch;
  const read = (file: string) => readFileSync(file, "utf8");
  const mirror = join(pilot.dir, claimPath);
  const local = read(mirror);
  const state = join(pilot.dir, ".git/spec-board");
  const sent = () => read(join(origin, "attempts")).trim().split("\n");
  expect(await invoke(confirm, 1)).toBeUndefined();
  allow();
  expect(sent()).toContain([feature, head, ref].join(" "));
  const refsPerPush = docs === "main" ? 2 : 1;
  expect(sent().some(row => row.startsWith(main + " ") && row.endsWith(" refs/heads/main"))).toBe(docs === "main");
  expect(remote("show-ref")).toBe(before);
  expect(read(mirror)).toBe(local);
  expect(pilot.git("rev-parse", "HEAD")).toBe(head);
  const intents = join(state, "handoff-intents");
  const files = readdirSync(intents);
  expect(files).toHaveLength(1);
  const intent = join(intents, files[0]!);
  const original = read(intent);
  const held = () => {
    expect(sent()).toHaveLength(refsPerPush);
    expect(remote("show-ref")).toBe(before);
    expect(read(mirror)).toBe(local);
    expect(read(intent)).toBe(original);
    expect(existsSync(join(state, "workspace.lock"))).toBeFalse();
    expect(pilot.git("rev-parse", "HEAD")).toBe(head);
  };
  held();
  expect(await invoke(confirm, 1)).toBeUndefined();
  held();
  turn("handoff alpha 1", "spec");
  const git = join(pilot.dir, ".git");
  const receipt = readdirSync(git).filter(file => file.startsWith("spec-driven-handoff-rejected-"));
  expect(receipt).toHaveLength(1);
  const proof = join(git, receipt[0]!);
  const saved = join(qa, "saved-proof");
  renameSync(proof, saved);
  expect(await invoke(handoff, 1)).toBeUndefined();
  writeFileSync(proof, "0".repeat(64));
  expect(await invoke(handoff, 1)).toBeUndefined();
  renameSync(saved, proof);
  held();
  const fresh = await invoke(handoff);
  if (fresh?.kind !== "publication") throw Error("missing retry approval");
  expect(fresh.finalAnswer).not.toBe(question);
  for (const text of ["rejected", "Retry check", feature, head, main, JSON.stringify(note)]) expect(fresh.finalAnswer).toContain(text);
  if (docs === "branch") {
    expect(fresh.finalAnswer).toContain("only the feature branch");
    expect(fresh.finalAnswer).not.toContain("Publish only");
    expect(fresh.finalAnswer).not.toContain("release only");
  }
  held();
  reply(fresh.finalAnswer, "Yes, publish and hand off");
  const other = remote("commit-tree", feature + "^{tree}", "-p", feature, "-m", "moved after approval");
  async function moved(name: string, current: string, replacement: string) {
    remote("update-ref", name, replacement, current);
    expect(await invoke(confirm, 1)).toBeUndefined();
    expect(remote("rev-parse", name)).toBe(replacement);
    remote("update-ref", name, current, replacement);
    held();
  }
  await moved(ref, feature, other);
  if (docs === "branch") {
    await moved("refs/heads/main", main, other);
    const claim = claimRef("alpha", "1");
    const heldClaim = remote("rev-parse", claim);
    const current = decodeRemoteClaimDocument(remote("log", "-1", "--format=%B", heldClaim), heldClaim);
    if (!current.ok) throw Error(current.reason);
    const { record, claim: owner } = current.value.document;
    const next = { ...record, ref: { ...owner.ref, id: crypto.randomUUID() } };
    await moved(claim, heldClaim, remote("commit-tree", heldClaim + "^{tree}", "-m", JSON.stringify(next)));
  }
  return async () => {
    expect(await invoke(confirm, 1)).toBeUndefined();
    expect(sent()).toHaveLength(2 * refsPerPush);
    expect(sent().filter(row => row === [feature, head, ref].join(" "))).toHaveLength(2);
    expect(read(intent)).toBe(original);
  };
}
