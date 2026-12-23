// The group of a spec whose code phases declare no `pr:`; its branch is feat/<spec>.
export const DEFAULT_PR_GROUP = "default";

export function isFinalPrGroup(layout: { finalPr?: object } | undefined, group: string | undefined): boolean {
  return layout?.finalPr !== undefined && group?.toLowerCase() === DEFAULT_PR_GROUP;
}
