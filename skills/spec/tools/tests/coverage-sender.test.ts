import { isLeftToSend } from "../record/unsent";
import { sendGroup } from "../sync/send";
import { close, computer } from "./coverage-computer";
import { cardDoc, phaseDoc, sourceDoc } from "./record-factories";
import { coverCard, updateCard } from "../commands/card/edit";
import { coverageDelivery } from "../cards/delivery";
import { docOf, seedRecord } from "./fake-record";
import { endCard } from "../commands/card/close";
import { expect, test } from "bun:test";
import { listCards } from "../commands/card/list";
import { LIVE_LAYOUT } from "../record/layout";
import { phaseDocPath, specDocPath } from "../plan/kinds";
import { specStatusCommand } from "../commands/spec-status";

test("a queued close allocates only at delivery, including after losing the next number", async () => {
  using mac = computer();
  const { record, save, send } = mac;
  record.offline = true;
  const saved = save(close);
  if (saved.kind !== "saved") throw Error("expected a local edit");
  expect(saved.view.doc("cards/0/c1.json")).toMatchObject({ status: "done" });
  expect(saved.view.doc("cards/0/c2.json")).toBeUndefined();
  expect((await send()).kind).toBe("problem");
  record.offline = false;
  const other = cardDoc({ id: "c2", title: "Other" });
  record.racerBeforeNextPush = () => seedRecord(record, { "cards/0/c2.json": other });
  expect(await send()).toEqual({ kind: "sent", count: 1 });
  expect(docOf(record, "cards/0/c1.json")).toMatchObject({ status: "done", commitment: "promised", closed: { why: "delivered" } });
  expect(docOf(record, "cards/0/c3.json")).toMatchObject({ coveredBy: ["alpha"], commitment: "asked" });
  expect(docOf(record, "sources/c3/a.json")).toMatchObject({ ref: "spec:alpha" });
  expect(record.filesAt(record.commits.get(record.tip!)!.parent).has("cards/0/c3.json")).toBeFalse();
  expect(save({ action: "update", id: "c3", fields: { title: "Confirmed" } }).kind).toBe("saved");
  await send();
  expect(docOf(record, "cards/0/c3.json")).toMatchObject({ title: "Confirmed" });
  expect(docOf(record, "cards/0/c2.json")).toEqual(other);
});

test("a competing phase link already covers a dropped card", async () => {
  using mac = computer();
  mac.save({ ...close, status: "dropped" });
  mac.record.racerBeforeNextPush = () => seedRecord(mac.record, { "cards/0/c2.json": cardDoc({ id: "c2", coveredBy: ["alpha#2"] }) });
  await mac.send();
  expect(docOf(mac.record, "cards/0/c1.json")).toMatchObject({ status: "dropped" });
  expect(docOf(mac.record, "cards/0/c3.json")).toBeUndefined();
});

test("missing prep facts hold the unlink and its sources while another card goes ahead", async () => {
  using mac = computer(["draft", "alpha#2", "alpha#3"]);
  seedRecord(mac.record, { "cards/0/c2.json": cardDoc({ id: "c2" }) });
  mac.refresh();
  await updateCard(mac.tree.root, ["c1", "--work", "design"], mac.deps, "");
  await coverCard(mac.tree.root, ["c1", "--remove", "draft", "--remove", "alpha#2"], mac.deps, "");
  mac.save({ action: "source", source: sourceDoc({ card: "c1", role: "mention", quote: "Later" }) });
  mac.save({ action: "update", id: "c2", fields: { title: "Independent" } });
  await mac.send();
  expect(docOf(mac.record, "cards/0/c2.json")).toMatchObject({ title: "Independent" });
  expect(docOf(mac.record, "cards/0/c1.json")).toMatchObject({ tags: ["Work: design"], coveredBy: ["draft", "alpha#2", "alpha#3"] });
  expect(docOf(mac.record, "sources/c1/b.json")).toBeUndefined();
  expect(mac.waiting()).toHaveLength(2);
  expect(mac.waiting()[0]?.held).toBeFalse();
  mac.ports.complete = coverageDelivery(() => ({ claude: "---\nstatus: draft\n---\n# Early", brief: "> Start early" }));
  expect(await mac.send()).toEqual({ kind: "sent", count: 2 });
  expect(docOf(mac.record, "sources/c1/b.json")).toMatchObject({ quote: "Later" });
  expect(docOf(mac.record, "cards/0/c1.json")).toMatchObject({ coveredBy: ["alpha#3"] });
  expect(docOf(mac.record, "cards/0/c3.json")).toMatchObject({ coveredBy: ["draft"], title: "Early" });
  expect(docOf(mac.record, "sources/c3/a.json")).toMatchObject({ quote: "Start early" });
  expect(docOf(mac.record, "cards/0/c4.json")).toBeUndefined();
  expect(mac.save({ action: "cover", id: "c1", add: [], remove: ["draft"] }).kind).toBe("unchanged");
});

test.each([24, 25])("close replaces %i distinct specs in the original commit", async count => {
  const names = Array.from({ length: count }, (_, i) => "spec-" + i);
  using mac = computer([...names, "spec-0#1-3", "ended", "gone"]);
  mac.ports.complete = coverageDelivery(name => name === "gone" ? "deleted" : { claude: name === "ended" ? "---\nstatus: done\n---" : "# Work" });
  const before = mac.record.tip;
  mac.save(close);
  expect((await mac.send()).kind).toBe("sent");
  expect(mac.record.commits.get(mac.record.tip!)?.parent).toBe(before);
  expect(names.map((_, i) => docOf(mac.record, `cards/0/c${i + 2}.json`))).toMatchObject(names.map(name => ({ coveredBy: [name] })));
  expect(docOf(mac.record, `cards/0/c${count + 2}.json`)).toBeUndefined();
});

test("a rejected origin keeps the entire close queued until main alone fixes it", async () => {
  using mac = computer(["alpha", "prep"]);
  const before = mac.record.tip;
  mac.save(close);
  mac.ports.complete = coverageDelivery(name => name === "prep" ? { claude: "---\ncreated: bad\n---" } : undefined);
  await mac.send();
  expect(mac.record.tip).toBe(before);
  expect(mac.waiting()[0]).toMatchObject({ held: false, problem: expect.stringContaining("prep") });
  mac.ports.complete = coverageDelivery(() => ({ claude: "# Prep" }));
  expect((await mac.send()).kind).toBe("sent");
  expect(mac.waiting()).toBeEmpty();
});

test("the first coverage edit hands over an older sender with a queued close", async () => {
  using mac = computer();
  seedRecord(mac.record, { "cards/0/c2.json": cardDoc({ id: "c2", coveredBy: ["alpha"] }) });
  mac.refresh();
  expect(mac.save(close).kind).toBe("saved");
  const writer = () => mac.hub.db.query("SELECT value FROM meta WHERE key='min_writer'").get();
  expect(writer()).toEqual({ value: "2" });
  const line = await coverCard(mac.tree.root, ["c2", "--remove", "alpha"], mac.deps, "");
  expect(line).toContain("Replacement pending confirmation.");
  expect(writer()).toEqual({ value: "7" });
  expect(mac.starts).toEqual(["crm"]);
  expect((await mac.send()).kind).toBe("sent");
  expect(docOf(mac.record, "cards/0/c1.json")).toMatchObject({ status: "done" });
  expect(docOf(mac.record, "cards/0/c3.json")).toMatchObject({ coveredBy: ["alpha"] });
});

test("a close behind a work edit announces only confirmed coverage and inherits open phase work", async () => {
  using mac = computer();
  const list = (...args: string[]) => listCards(mac.tree.root, args, mac.deps, "");
  await updateCard(mac.tree.root, ["c1", "--work", "setup"], mac.deps, "");
  const answer = await endCard(mac.tree.root, "done", ["c1", "delivered"], mac.deps, "");
  expect(answer).toContain("Close saved here. Replacement pending confirmation.");
  expect(answer).not.toContain("c2");
  expect(mac.waiting().map(change => change.command)).toEqual(["cardWork", "cardWork"]);
  const { cardWork: _work, ...planners } = mac.ports.planners;
  const before = mac.record.tip;
  await sendGroup({ ...mac.ports, planners });
  expect(mac.record.tip).toBe(before);
  expect(isLeftToSend(mac.hub.db, mac.ports.project)).toBeTrue();
  expect(await mac.send()).toEqual({ kind: "sent", count: 2 });
  expect(docOf(mac.record, "cards/0/c1.json")).toMatchObject({ status: "done", tags: ["Work: setup"] });
  expect(JSON.parse(list("--json")).cards).toMatchObject([{ card: { id: "c2", coveredBy: ["alpha"], tags: [] }, work: ["code"] }]);
  const notice = "c1 closed. Work on alpha continues on c2.";
  expect(list()).toContain(notice);
  expect(list()).not.toContain(notice);
});

test.each(["none", "covered", "conflict"])("a delayed joined reopen rechecks status and coverage on a race: %s", async rival => {
  using mac = computer([]);
  const path = specDocPath("alpha");
  const spec = { ...docOf(mac.record, path) as object, layout: LIVE_LAYOUT, followUps: ["2"] };
  const before = seedRecord(mac.record, {
    [path]: { ...spec, status: "done" },
    [phaseDocPath("alpha", "2")]: phaseDoc({ id: "2", work: "ask", code: false }),
  });
  mac.refresh();
  const result = await specStatusCommand(mac.tree.root, ["alpha", "active"], mac.deps.runner, mac.deps);
  expect(result).toContain("saved here");
  expect(mac.record.tip).toBe(before);
  if (rival === "none") {
    expect(mac.waiting()).toMatchObject([{ command: "explicit-status", args: { key: "status", expected: "done", value: "active" } }]);
    expect(mac.hub.db.query("SELECT value FROM meta WHERE key='min_writer'").get()).toEqual({ value: "7" });
    expect(mac.starts).toEqual(["crm"]);
    const { "explicit-status": _status, ...planners } = mac.ports.planners;
    await sendGroup({ ...mac.ports, planners });
    expect(mac.record.tip).toBe(before);
    expect(isLeftToSend(mac.hub.db, mac.ports.project)).toBeTrue();
  }
  if (rival === "covered") mac.record.racerBeforeNextPush = () => seedRecord(mac.record, { "cards/0/c2.json": cardDoc({ id: "c2", coveredBy: ["alpha#2"] }) });
  if (rival === "conflict") mac.record.racerBeforeNextPush = () => seedRecord(mac.record, { [path]: { ...spec, status: "abandoned" } });
  await mac.send();
  expect(docOf(mac.record, path)).toMatchObject({ status: rival === "conflict" ? "abandoned" : "active" });
  if (rival !== "conflict") expect(docOf(mac.record, path)).not.toHaveProperty("followUps");
  if (rival === "none") {
    expect(mac.record.commits.get(mac.record.tip!)?.parent).toBe(before);
    expect(docOf(mac.record, "cards/0/c2.json")).toMatchObject({ coveredBy: ["alpha"] });
  } else if (rival === "covered") expect(docOf(mac.record, "cards/0/c2.json")).toMatchObject({ coveredBy: ["alpha#2"] });
  else expect(docOf(mac.record, "cards/0/c2.json")).toBeUndefined();
  expect(docOf(mac.record, "cards/0/c3.json")).toBeUndefined();
});

test.each([false, true])("list announces the confirmed replacement once after a lost answer and later edit (reload %s)", async reload => {
  using mac = computer();
  const list = (...args: string[]) => listCards(mac.tree.root, args, mac.deps, "");
  mac.save(close);
  mac.record.nextPush = "lost";
  expect((await mac.send()).kind).toBe("problem");
  const notice = "c1 closed. Work on alpha continues on c2.";
  expect(list()).not.toContain(notice);
  seedRecord(mac.record, { "cards/0/c2.json": cardDoc({ id: "c2", coveredBy: [], title: "Changed later" }) });
  if (reload) mac.home.raw(db => db.run("UPDATE synced SET record_tip = NULL"));
  mac.refresh();
  expect(JSON.parse(list("--json")).cards).toHaveLength(1);
  expect(list()).toContain(notice);
  expect(list()).not.toContain(notice);
});

test("a size failure names the pending close and never commits a partial batch", async () => {
  using mac = computer(Array.from({ length: 25 }, (_, index) => "item-" + index));
  mac.ports.complete = coverageDelivery(() => ({ claude: "# Item" }));
  mac.ports.record = { commit: () => ({ ok: false, reason: "commit too large" }), push: mac.record.push };
  const before = mac.record.tip;
  mac.save(close);
  expect(await mac.send()).toMatchObject({ kind: "problem", reason: expect.stringContaining("too large") });
  expect(mac.record.tip).toBe(before);
  expect(mac.waiting()).toMatchObject([{ held: false, problem: expect.stringContaining("too large") }]);
});

test("unlink ignores a nonexistent extra removal but repairs links lost on the actual board", async () => {
  using mac = computer();
  await coverCard(mac.tree.root, ["c1", "--remove", "alpha", "--remove", "typo"], mac.deps, "");
  expect((await mac.send()).kind).toBe("sent");
  expect(docOf(mac.record, "cards/0/c2.json")).toMatchObject({ coveredBy: ["alpha"] });
});

test("a legacy writer that already ended the card leaves its missing coverage to replay", async () => {
  using mac = computer();
  mac.save(close);
  seedRecord(mac.record, { "cards/0/c1.json": cardDoc({ id: "c1", status: "done", closed: { by: "Other", at: "2026-12-26", why: "finished" }, coveredBy: ["alpha"] }) });
  await mac.send();
  expect(docOf(mac.record, "cards/0/c1.json")).toMatchObject({ closed: { by: "Other" } });
  expect(docOf(mac.record, "cards/0/c2.json")).toMatchObject({ coveredBy: ["alpha"] });
});

test("replaying an unlink already sent elsewhere still checks for a missing card", async () => {
  using mac = computer();
  await coverCard(mac.tree.root, ["c1", "--remove", "alpha"], mac.deps, "");
  seedRecord(mac.record, { "cards/0/c1.json": cardDoc({ id: "c1", coveredBy: [] }) });
  await mac.send();
  expect(docOf(mac.record, "cards/0/c2.json")).toMatchObject({ coveredBy: ["alpha"] });
});
