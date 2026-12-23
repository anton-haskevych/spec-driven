import { digest } from "../../core/digest";
import { numberField, parseFrontmatter, stringField } from "../../core/frontmatter";
import { childLines, sectionLines } from "../../core/markdown-sections";
import { parseLaunchTitle } from "../../launch/title";
import { DEFAULT_SETTINGS } from "../../playbook/settings";
import { codexThread } from "../../runtime/identity";
import type { CrewQuestion, CrewRun, Worker } from "../rules/crews";

// Reads the note a crew was kept in before the hub (`run.md`, `run-<spec>.md`). The overseer wrote in it by hand too, so
// only lines in the shape our commands used count.

export const RUN_FILE = /^run(?:-(.+))?\.md$/;

export interface OldRun {
  run: CrewRun;
  // Each is a worker by its session. Whether it still runs only its host can say.
  launched: Worker[];
  questions: CrewQuestion[];
  // Phases to go on with first, also those that were stood down, with their folder. An overseer started those again by hand,
  // and nobody would remember them now.
  again: { spec: string; phase: string; cwd?: string }[];
  // Reviews a worker was already sent for.
  reviews: { text: string; spec: string; target: string }[];
  // What couldn't be read.
  unread: string[];
}

interface Clone { project: string; commonDir: string }

export function oldRun(name: string, note: string, clone: Clone): OldRun | undefined {
  const parsed = parseFrontmatter(note);
  const data = parsed.kind === "ok" ? parsed.data : {};
  const [, spec] = RUN_FILE.exec(name) ?? [];
  const startedAt = Date.parse(stringField(data, "started") ?? "");
  if (!Number.isFinite(startedAt)) return undefined;
  const state = stringField(data, "state");
  // Its overseer's own tick wrote this section, and without it nothing started in the background.
  const startsByItself = state === "running" && sectionLines(note, "Delegated successor").length > 0;
  const overseer = stringField(data, "controller-revision")?.startsWith("handoff-") ? undefined : stringField(data, "overseer");
  const run: CrewRun = {
    id: digest([clone.commonDir, name, startedAt]), ...clone, ...(spec && { spec }), ...(overseer && { overseer }),
    runner: stringField(data, "runner") ?? "", state: startsByItself ? "running" : state === "finished" ? state : "paused",
    workers: numberField(data, "workers") ?? DEFAULT_SETTINGS.crew.workers, babysitters: numberField(data, "babysitters") ?? DEFAULT_SETTINGS.crew.babysitters,
    startedAt, ...(state === "finished" && { finishedAt: lastLogged(note) ?? startedAt }),
  };
  const { questions, left } = questionsIn(note);
  return {
    run, launched: sectionLines(note, "Launched").flatMap((line) => launchedWorker(line, run)), questions, unread: left ? [`${left} line${left === 1 ? "" : "s"} under Questions in ${name}`] : [],
    again: [...sectionLines(note, "Continue phase").flatMap((line) => {
      const { sub, spec: on, phase } = parseLaunchTitle(line) ?? {};
      return sub === "execute" && on && phase ? [{ spec: on, phase }] : [];
    }), ...stoodDownIn(note)],
    reviews: ["Review launches", "Log"].flatMap((section) => sectionLines(note, section)).flatMap(reviewIn),
  };
}

const lastLogged = (note: string) => sectionLines(note, "Log").map((line) => Date.parse(line.slice(2).split(" ")[0] ?? "")).findLast(Number.isFinite);

function launchedWorker(line: string, { id: run, project }: CrewRun): Worker[] {
  const [, session, title, at] = /^- (\S+) · (.+) · (\S+)$/.exec(line) ?? [];
  const { spec, sub, phase, group } = parseLaunchTitle(title ?? "") ?? {};
  const target = phase ?? group;
  const madeAt = Date.parse(at ?? "");
  if (!session || !title || !spec || !target || !Number.isFinite(madeAt) || (sub !== "execute" && sub !== "babysit")) return [];
  const thread = codexThread(session);
  return [{ id: `${run} ${session}`, project, run, host: thread === undefined ? "claude" : "codex", kind: sub, spec, target, title, madeAt, sentAt: madeAt, state: "started", session, ...(thread && { thread }) }];
}

const QUESTION = /^- \[(\w+)\] (\S+) (\S+) · (.+)$/;

function questionsIn(note: string): { questions: CrewQuestion[]; left: number } {
  const lines = sectionLines(note, "Questions");
  const questions = lines.flatMap((line, at) => {
    const [, , spec, phase, rest] = QUESTION.exec(line) ?? [];
    if (!spec || !phase || !rest) return [];
    const asked = Date.parse(/(?:^| · )asked (\S+)/.exec(rest)?.[1] ?? "");
    const [, answered, answer] = childLines(lines, at).map((child) => /^\s+- answer (\S+)(.*)$/.exec(child)).find((match) => match) ?? [];
    const answeredAt = Date.parse(answered ?? "");
    return [{ spec, phase, text: rest.replace(/^asked \S+ · /, ""), askedAt: Number.isFinite(asked) ? asked : 0, ...(answer !== undefined && { answer: answer.trim() || "answered", answeredAt: Number.isFinite(answeredAt) ? answeredAt : 0 }) }];
  }).map((question, at) => ({ number: at + 1, ...question }));
  return { questions, left: lines.filter((line) => !/^\s/.test(line)).length - questions.length };
}

function stoodDownIn(note: string): OldRun["again"] {
  return sectionLines(note, "Stood down").flatMap((line) => {
    const [, spec, phase, cwd] = /^- (\S+) (\S+) · tree (\S+)/.exec(line) ?? [];
    return spec && phase && cwd ? [{ spec, phase, cwd }] : [];
  });
}

function reviewIn(line: string): OldRun["reviews"] {
  const [text, spec, target] = /relaunched for review \d+ · #\d+ · (\S+) (\S+)/.exec(line) ?? [];
  return text && spec && target ? [{ text, spec, target }] : [];
}
