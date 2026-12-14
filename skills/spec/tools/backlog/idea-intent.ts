export interface IdeaText { title: string; quote: string }

export function ideaQuestion({ title, quote }: IdeaText, others: readonly IdeaText[] = []) {
  if (!quote.trim() || /^(?:it|this|that|\?+)$/i.test(quote.trim()))
    return "What idea should I save?";
  if (!title.trim() || title.trim() !== title || /[\r\n\0]/.test(title))
    return "Which title should I use for this idea?";
  if (/^(?:close|drop|archive|append|edit|update|delete|prep|promote|cancel|stop|do not|don't|instead of)\b/i.test(quote.trim()))
    return "Do you want a new idea or a change to an existing one? Name the intended action and target.";
  if (others.some(other => other.title.trim().toLowerCase() === title.toLowerCase() || other.quote.trim() === quote.trim()))
    return "This matches existing work. Which item should I use?";
}
