import type { Task } from "../../plan/docs/phase-doc";
import { isGateItem } from "../../core/gate";

// The words of a parked commit as the board keeps them. The recommendation has a paragraph or the last lines for itself.
export function questionIn(words: string): { question: string; recommend?: string } {
  const found = /^[ \t]*Recommend(?:ed|ation)?:[ \t]*((?:.+\n?)+)/im.exec(words);
  const question = found ? words.replace(found[0], "").replace(/\n{3,}/g, "\n\n").trim() : "";
  return question && found ? { question, recommend: found[1]!.trim() } : { question: words.trim() };
}

interface Gates {
  isApproved(task: string): boolean;
  // The project passes gates of this phase's kind without asking.
  passesItself: boolean;
}

// The gates a cloud worker is past, though nobody ticked them: no commit of it can. They come before anything else that is open.
export function passedGates(tasks: readonly Task[], { isApproved, passesItself }: Gates): { passed: { task: Task; isApproved: boolean }[]; waits?: Task } {
  const passed: { task: Task; isApproved: boolean }[] = [];
  for (const task of tasks.filter(({ done }) => !done)) {
    if (!(task.gate || isGateItem(task.text))) return { passed };
    const approved = isApproved(task.id);
    if (!approved && !passesItself) return { passed, waits: task };
    passed.push({ task, isApproved: approved });
  }
  return { passed };
}
