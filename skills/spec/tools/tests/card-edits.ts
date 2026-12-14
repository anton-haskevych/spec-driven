import assert from "node:assert/strict";
import { cardDocPath, sourceDocPath } from "../cards/paths";
import type { setup } from "./question-coordination";

type Board = Awaited<ReturnType<typeof setup>>;

async function oneCardEdit(f: Board, args: string[], request: string) {
  const before = f.tip();
  const sends = f.sends.length;
  const result = await f.start(args, request);
  assert.equal(result.ok && result.value.kind, "landed");
  assert.equal(f.remote("rev-parse", f.tip() + "^"), before);
  assert.partialDeepStrictEqual(f.doc(f.stamp), { ...f.actor, mode: "execute", spec: "alpha" });
  assert(!(await f.run(args)).ok);
  assert.equal(f.sends.length, sends + 1);
  assert(!f.stages.includes("reply"));
}

export async function cardEdits(f: Board) {
  const card = cardDocPath("c96");
  const version = f.version(card);
  const edit = ["card", "update", "c96", "--status", "doing", "--if-version", version];

  const request = 'card source c96 --quote "Both  copies\\nverbatim" --app chat';
  const quote = "Both  copies\nverbatim";
  const args = ["card", "source", "c96", "--quote", quote, "--app", "chat"];
  for (const other of [args.with(6, "mail"), [...args, "--role", "evidence"], [...args, "--ref", "Other"],
    [...args, "--person", "Alice"], [...args, "--at", "2026-12-12"], [...args, "--ref-url", "https://example.invalid"]])
    assert(!(await f.start(other, request)).ok);
  assert(!(await f.start(edit, "status alpha")).ok);
  assert(!(await f.start(["card", "update", "c96", "--title", "Keep", "--status", "doing"],
    'card update c96 --title "Keep --status doing"')).ok);
  assert.equal(f.sends.length, 0);
  assert.deepEqual(f.queue(), []);
  await oneCardEdit(f, edit, edit.join(" "));
  assert.equal(f.doc(card).status, "doing");
  assert(!(await f.start(edit)).ok);
  await oneCardEdit(f, args, request);
  const mention = sourceDocPath("c96", "b");
  assert.partialDeepStrictEqual(f.doc(mention), { actor: f.actor, quote, ref: "session " + f.own.id });
  const evidence = [...args.with(4, "Original wording"), "--role", "evidence", "--at", "2026-12-12", "--ref", "page 2"];
  await oneCardEdit(f, evidence, 'card source c96 --quote "Original wording" --app chat --role evidence --at 2026-12-12 --ref "page 2"');
  assert.partialDeepStrictEqual(f.doc(sourceDocPath("c96", "c")), { actor: f.actor, role: "evidence", ref: "page 2" });
  return mention;
}
