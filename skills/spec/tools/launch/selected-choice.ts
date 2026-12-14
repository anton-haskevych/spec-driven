import { numberedArgs, previewArgs } from "./numbered-choice";

export type Choice = { text: string; numbers: string[]; host?: "codex" | "claude"; paste?: string };

export function selectedChoice(argv: readonly string[]): Choice | undefined {
  if (!Array.isArray(argv) || argv[0] !== "next" || argv.some(word => typeof word !== "string")) return;
  const many = previewArgs(argv);
  if (many) return many;
  const single = numberedArgs(argv);
  if (single) return { numbers: [single.number], text: single.text, host: single.host };
  const [, row, flag, host] = argv;
  if (!row || (argv.length !== 2 && !(argv.length === 4 && flag === "--host" && (host === "codex" || host === "claude")))) return;
  const text = argv.slice(1).join(" ");
  const override = host === "claude" || host === "codex" ? host : undefined;
  if (/^(yes|go)$/i.test(row)) return { text, numbers: ["1"], host: override };
  if (/^[1-3]\. [^\r\n]+$/u.test(row) && row.length < 8192)
    return { text, numbers: [row[0]!], host: override, paste: row };
}

export function selectedTarget(answer: string, menu: string, number: string, target: { spec: string; phase: string; cwd: string }) {
  const line = menu.split("\n")[Number(number)];
  if (!line?.startsWith(number + ". " + target.spec + " " + target.phase + " — ")
    || !line.endsWith(" · " + JSON.stringify(target.cwd))) return false;
  const pasted = answer === line || answer === line + " --host codex";
  const words = pasted ? [line, ...(answer === line ? [] : ["--host", "codex"])] : answer.split(" ");
  const choice = selectedChoice(["next", ...words]);
  return !!choice && choice.text === answer && choice.host !== "claude" && choice.numbers.includes(number)
    && (!choice.paste || choice.paste === line);
}
