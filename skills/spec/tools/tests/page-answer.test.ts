import { beforeEach, describe, expect, test } from "bun:test";
import { answerFromPage, type AnswerDeps } from "../page/answer";
import { questionDocPath } from "../plan/kinds";
import { blobVersion, serializeDoc } from "../record/document";
import { docOf, fakeChanges, fakeRecord, seedRecord, type FakeRecord } from "./fake-record";
import { planning } from "../plan/intents";
import { PAGE_NOW, pageDocs } from "./page-fixture";

const Q12 = questionDocPath("schedule-fixes", "q12");

describe("answering a question from the page", () => {
  let record: FakeRecord;
  let deps: AnswerDeps;
  const shown = () => blobVersion(record.filesAt(record.tip).get(Q12) ?? "");

  beforeEach(() => {
    record = fakeRecord();
    seedRecord(record, pageDocs());
    deps = {
      async send(intent, plan) {
        const saved = fakeChanges(record).save({ command: "answer", args: intent }, plan, planning);
        if (saved.kind === "saved") await saved.send?.();
        return saved;
      },
      by: "Anton",
      now: () => PAGE_NOW,
    };
  });

  test("lands the answer with who and when, at the version the page showed", async () => {
    const reply = await answerFromPage({ spec: "schedule-fixes", id: "q12", text: "No reset", ifVersion: shown() }, deps);
    expect(reply).toEqual({ status: 200, body: { ok: true, line: 'question: q12 answered on phase 3: "No reset" (Anton)' } });
    expect(docOf(record, Q12)).toMatchObject({ answer: { text: "No reset", by: "Anton" } });
  });

  test("a question changed since the page showed it is a conflict, and nothing is written", async () => {
    const before = shown();
    record.landFromAnotherMachine([{ path: Q12, text: serializeDoc({ ...(pageDocs()[Q12] as object), question: "Reset it weekly?" }) }]);
    const tip = record.tip;
    const reply = await answerFromPage({ spec: "schedule-fixes", id: "q12", text: "No reset", ifVersion: before }, deps);
    expect(reply).toEqual({ status: 409, body: { ok: false, line: "q12 changed since this page showed it; here it is as it is now.", conflict: true } });
    expect(record.tip).toBe(tip);
  });

  test("someone answered first: refused with who and what they said", async () => {
    const version = shown();
    await answerFromPage({ spec: "schedule-fixes", id: "q12", text: "Reset daily", ifVersion: version }, { ...deps, by: "Taras" });
    const reply = await answerFromPage({ spec: "schedule-fixes", id: "q12", text: "No reset", ifVersion: version }, deps);
    expect(reply.status).toBe(409);
    expect(reply.body.line).toContain('was answered 2026-11-13T20:00:00+00:00 by Taras: "Reset daily"');
  });

  test("anything but a well-formed answer is refused before it is sent", async () => {
    const sent: unknown[] = [];
    const counting = { ...deps, send: async (...args: Parameters<AnswerDeps["send"]>) => (sent.push(args), undefined) };
    expect((await answerFromPage("No reset", counting)).status).toBe(400);
    expect((await answerFromPage({ spec: "schedule-fixes", id: "q12", text: "  ", ifVersion: "v" }, counting)).body.line).toBe("an answer needs words");
    expect((await answerFromPage({ spec: "schedule-fixes", id: "c90", text: "x", ifVersion: "v" }, counting)).body.line).toBe("the answer names no question");
    expect((await answerFromPage({ spec: "../x", id: "q12", text: "x", ifVersion: "v" }, counting)).body.line).toBe("the answer names no spec");
    expect((await answerFromPage({ spec: "schedule-fixes", id: "q12", text: "x" }, counting)).body.line).toBe("the answer names no version; reload the page");
    expect(sent).toEqual([]);
  });
});
