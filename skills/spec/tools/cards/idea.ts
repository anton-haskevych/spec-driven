import { type IdeaText } from "../backlog/idea-intent";

export type IdeaCard = IdeaText & {
  action: "card-idea"; expectedTip: string; turn: string; at: string; generation: string;
};

