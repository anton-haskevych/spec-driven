interface Target {
  generation: string;
  spec: string;
  phase: string;
  specVersion: string;
  phaseVersion: string;
}

type Ask = Target & { action: "ask" | "park"; question: string; recommend?: string };
type Answer = Target & { action: "answer" | "unpark"; id: string; questionVersion: string };
export type QuestionRequest = Ask | Answer;

