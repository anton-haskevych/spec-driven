import { change } from "../hub/change";
import { read, type Hub } from "../hub/open";
import type { Question } from "./git-answer-rules";

export interface StoredAnswer {
  answer: string;
  // The main it was asked about. Absent: it holds whatever main is.
  main?: string;
}

// Where answers outlive the process. Without it each one asks again, so nobody hears about a problem here.
export interface AnswerStore {
  find(question: Question): StoredAnswer | undefined;
  keep(question: Question, answer: StoredAnswer): void;
}

const keyOf = (project: string, question: Question): [string, string, string, string] =>
  [project, question.asks, question.about, question.asks === "paths changed" ? "" : question.against];

export function answersInHub(hub: Hub, project: string): AnswerStore {
  return {
    find(question) {
      const row = read(hub, (db) => db.query<{ answer: string; main: string | null }, [string, string, string, string]>(
        "SELECT answer, main_tip AS main FROM git_answers WHERE project = ? AND question = ? AND about = ? AND against = ?").get(...keyOf(project, question)));
      return row.ok && row.value ? { answer: row.value.answer, ...(row.value.main !== null && { main: row.value.main }) } : undefined;
    },
    keep(question, { answer, main }) {
      change(hub, (db) => {
        db.run(`INSERT INTO git_answers (project, question, about, against, answer, main_tip) VALUES (?, ?, ?, ?, ?, ?)
          ON CONFLICT (project, question, about, against) DO UPDATE SET answer = excluded.answer, main_tip = excluded.main_tip`, [...keyOf(project, question), answer, main ?? null]);
        return { ok: true, value: undefined, events: "bookkeeping" };
      });
    },
  };
}
