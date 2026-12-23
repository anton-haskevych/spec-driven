import type { SpecDoc } from "./docs/spec-doc";

// Of the shared branch's phases, the ones a sealed release carries. Without one the final PR carries them all.
export function carriedPhases<T extends { id: string }>(phases: readonly T[], spec: Pick<SpecDoc, "release"> | undefined): T[] {
  const sealed = spec?.release?.sealed;
  return phases.filter(({ id }) => !sealed || sealed.phases.some((phase) => phase.id === id));
}
