import { join } from "node:path";
import { chatMessage } from "../launch/open-chat";
import { launchPrompt, type LaunchRequest } from "../launch/request";
import type { StartRequest } from "../runtime/worker-host";
import type { RuntimeId } from "../runtime/sessions";

const SKILL = join(import.meta.dir, "../../SKILL.md");

interface CrewStart {
  runtime: RuntimeId;
  cwd: string;
  title: string;
  request: LaunchRequest;
  brief: { text: string; file: string };
  // The plugin release the worker has to run.
  revision: string;
}

// What a crew worker gets on each host. A Claude worker skips permission prompts and keeps its brief in its system
// prompt. A Codex worker finds everything in its first message, which its later checks read again.
export function workerStart(start: CrewStart): StartRequest {
  const { runtime, cwd, title, request, brief } = start;
  switch (runtime) {
    case "claude": return { cwd, title, prompt: launchPrompt(request), permissions: "bypassPermissions", brief: brief.file };
    case "codex": return codexStart(start);
  }
}

interface OverseerStart {
  runtime: RuntimeId;
  cwd: string;
  title: string;
  spec?: string;
  // Those of the chat that starts it.
  permissions: string;
}

// The ordinary command and nothing in front of it. Claude keeps any other text as something a person typed.
export function overseerStart({ runtime, cwd, title, spec, permissions }: OverseerStart): StartRequest {
  const request = { subCommand: "oversee-crew", ...(spec !== undefined && { spec }) };
  switch (runtime) {
    case "claude": return { cwd, title, prompt: launchPrompt(request), permissions };
    case "codex": return { cwd, title, skill: SKILL, prompt: chatMessage(request), permissions };
  }
}

function codexStart({ cwd, title, request, brief, revision }: CrewStart): StartRequest {
  const { subCommand, spec, target, hold } = request;
  return { cwd, title, skill: SKILL, prompt: [
    "Assigned crew member. Use the ordinary crew section in native-entry.md.",
    "Request: " + [subCommand, spec, target, ...(hold ? ["hold"] : [])].join(" "), "Expected package revision: " + revision, brief.text,
    "Assigned skill: " + SKILL,
    "Open this exact file first, even if discovery lists a newer alias. Use its sibling native-entry.md and its tools/codex.ts.",
    "Keep the Expected package revision. If the assigned package is missing or mismatched, stop and preserve the assignment.",
  ].join("\n") };
}
