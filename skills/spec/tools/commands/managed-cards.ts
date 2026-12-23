import { type IdeaCard } from "../cards/idea";
import { type CardFields } from "../cards/plans";
import type { SourceDoc } from "../cards/source-doc";

export type CardRequest =
  | IdeaCard
  | { action: "card-import"; slug: string; backlogVersion: string; covers?: readonly string[] }
  | { action: "card-source"; source: SourceDoc; cardVersion: string; expectedTip?: string }
  | { action: "card-update"; id: string; fields: CardFields; cardVersion: string; expectedTip: string };

