import { isRecord } from "../../core/frontmatter";
import { optionalText, requiredText, stringArray, withoutUndefined } from "../../core/read-fields";

// A lane's push as the board knew it then. A later split or tick must not rewrite whose work it was.
export interface LanePusher {
  // The lane's PR group.
  lane: string;
  phase?: string;
  // The phase still had tasks open that a commit closes.
  unfinished?: true;
  // Other phases of the lane somebody had started and not finished: their commits can be in this push too.
  beside?: string[];
}

// Who moved the integration branch from one commit to the next. "sitter": the worker of its PR.
export interface BranchPush {
  from: string;
  to: string;
  by: LanePusher | "sitter";
}

export function readBranchPushes(value: unknown, problems: string[]): BranchPush[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value)) {
    problems.push("specBranch.pushes must be a list");
    return undefined;
  }
  return value.map((push: unknown) => {
    const fields = isRecord(push) ? push : {};
    return {
      from: requiredText(fields.from, "push from", problems) ?? "",
      to: requiredText(fields.to, "push to", problems) ?? "",
      by: readPusher(fields.by, problems),
    };
  });
}

function readPusher(value: unknown, problems: string[]): BranchPush["by"] {
  if (value === "sitter") return value;
  const fields = isRecord(value) ? value : {};
  return withoutUndefined({
    lane: requiredText(fields.lane, "push lane", problems) ?? "",
    phase: optionalText(fields.phase, "push phase", problems),
    unfinished: fields.unfinished === true ? (true as const) : undefined,
    beside: fields.beside === undefined ? undefined : stringArray(fields.beside, "push beside", problems),
  });
}

// Commits of the integration branch nobody accounted for, settled by the overseer who looked at them.
export interface Attribution {
  commit: string;
  by: { phase: string } | "sitter";
}

export function readAttributions(value: unknown, problems: string[]): Attribution[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value)) {
    problems.push("specBranch.attributed must be a list");
    return undefined;
  }
  return value.map((each: unknown) => {
    const fields = isRecord(each) ? each : {};
    const phase = isRecord(fields.by) ? fields.by.phase : undefined;
    return {
      commit: requiredText(fields.commit, "attributed commit", problems) ?? "",
      by: fields.by === "sitter" ? "sitter" : { phase: requiredText(phase, "attributed phase", problems) ?? "" },
    };
  });
}
