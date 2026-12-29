import type { RecordPlan } from "../record/write";
import type { CardIntent } from "./intents";
import { closeCardPlan } from "./close";
import { coverPlan } from "./cover";
import { setTagPlan, tagCardPlan } from "./tags";
import { cardSourcePlan, updateCardPlan, type See } from "./plans";

export function cardIntentPlan(intent: CardIntent, see?: See): RecordPlan {
  if (intent.action === "work") return intent.ifVersion ? updateCardPlan(intent, see) : tagCardPlan(intent, see);
  if (intent.action === "update") return updateCardPlan(intent, see);
  if (intent.action === "cover") return coverPlan(intent, see);
  if (intent.action === "close") return closeCardPlan(intent, see);
  if (intent.action === "tag") return tagCardPlan(intent, see);
  if (intent.action === "tag-set") return setTagPlan(intent, see);
  return cardSourcePlan(intent.source, see);
}
