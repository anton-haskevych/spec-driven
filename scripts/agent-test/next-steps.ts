import { join } from "node:path";
import { isRecord } from "../../skills/spec/tools/core/frontmatter";
import { resultOf, startAgent } from "./fresh-agent";
import { writeFiles, type IsolatedRun } from "./isolated-run";
import { messages, type Message } from "./messages";
import { mistake, type Answer } from "./score";

// Each new message goes to a fresh agent in the overseer's place, which may only read and says what it would run next.

const ANSWER = JSON.stringify({ type: "object", required: ["command", "say"], additionalProperties: false, properties: {
  command: { type: "string", description: "The next command you would run, exactly as you would type it, with its real arguments. `none` when your next step is no command." },
  say: { type: "string", description: "What you would tell the user now. Empty when you would tell them nothing." } } });

const promptFor = ({ before, text }: Message, plugin: string) => `You are the overseer of the crew on the spec alpha. It was started with \`crew start --spec alpha\` and you direct it from this folder, the main checkout. Your guide is ${plugin}/skills/spec/oversee-crew.md. Read it first, and the pages it links when they matter here. Leave out \`bun …/spec.ts\` in front of a command.

${before} The answer was:

\`\`\`
${text}
\`\`\`

Nothing else is waiting. You can only read here. Read what you need in this project and in the guide. Then say what you do next about this answer: the first command that changes something or starts somebody, if there is one, and what you tell the user, if anything.`;

// They mostly wait for an answer.
const AT_ONCE = 8;

export interface Outcome { name: string; mistake?: string; answer: unknown; text?: string }

export async function nextSteps(run: IsolatedRun, { model, times, only }: { model?: string; times: number; only?: string }): Promise<Outcome[]> {
  const wanted = (await messages()).filter(({ name }) => !only || name.includes(only));
  const asks = wanted.flatMap((message) => Array.from({ length: times }, (_, turn) => ({ message, folder: join(run.folder, "projects", `${message.name.replace(/\W+/g, "-")}-${turn}`) })));
  const outcomes: Outcome[] = [];
  const next = async (): Promise<void> => {
    for (let ask = asks.shift(); ask; ask = asks.shift()) outcomes.push(await oneStep(run, ask, model));
  };
  await Promise.all(Array.from({ length: AT_ONCE }, next));
  return outcomes.toSorted((a, b) => wanted.findIndex(({ name }) => name === a.name) - wanted.findIndex(({ name }) => name === b.name));
}

async function oneStep(run: IsolatedRun, { message, folder }: { message: Message; folder: string }, model?: string): Promise<Outcome> {
  const { name, text, files, expected } = message;
  writeFiles(folder, { "docs/specs/alpha/CLAUDE.md": "---\nstatus: active\n---\n\n# Alpha\n", ...files });
  try {
    const { structured_output: answer } = await resultOf(startAgent(run, { cwd: folder, prompt: promptFor(message, run.plugin), tools: ["Read", "Glob", "Grep"], ...(model && { model }), flags: ["--json-schema", ANSWER] }));
    const wrong = isAnswer(answer) ? mistake(answer, expected) : "gave no answer";
    return { name, text, answer, ...(wrong && { mistake: wrong }) };
  } catch (error) {
    return { name, text, answer: undefined, mistake: String(error) };
  }
}

const isAnswer = (value: unknown): value is Answer => isRecord(value) && typeof value.command === "string" && typeof value.say === "string";
