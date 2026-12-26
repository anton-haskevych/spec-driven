import { boardMe, loadRuntimeBoardInputs, type RuntimeBoardRunners } from "../board/load";
import type { Result } from "../core/result";
import { loadSettings } from "../playbook/settings";
import type { SessionRef } from "../runtime/sessions";
import { buildPageModel, type PageModel } from "./model";

export async function loadPageModel(projectDir: string, runners: RuntimeBoardRunners, now: Date, own?: SessionRef): Promise<Result<PageModel>> {
  const inputs = await loadRuntimeBoardInputs(projectDir, { local: false }, runners, now);
  if (!inputs.ok) return inputs;
  const context = { people: loadSettings(projectDir).board.people, now };
  return { ok: true, value: buildPageModel(inputs.value, context, boardMe(projectDir, runners.runner), own) };
}
