type Step = "research" | "create" | "invite-review";

function words(text: string) {
  return text.trim().toLowerCase().replace(/[.!]+$/, "").replace(/,?\s+/g, " ");
}

export function planningChange(text: string) {
  return /^(?:(?:yes but|no|please|actually) )?(?:change|correct|revise|replace|remove|add|keep|include|use|update|make|show|instead) .+/.test(words(text))
    && !/\b(stop|pause|wait|hold|later|cancel|don't|do not)\b/i.test(text);
}

export function planningIntent(step: Step, text: string, spec: string, shared = false) {
  const answer = words(text);
  if (shared) {
    if (["publish only", "publication only", "deliver only", "publish the plan", "publish without review", "just publish"].includes(answer)) return "deliver";
    if (["publish and review", "publication and review", "deliver and review", "publish and review it", "review " + spec, "publish and get it reviewed"].includes(answer))
      return "review";
    return;
  }
  const assent = /^(?:(?:yes|yeah|yep|sure|ok|okay|that looks good|looks good|sounds good|looks right|that's right|approved)(?: to me)?(?: go ahead| please)?|go ahead|go|proceed|ship it)$/.test(answer);
  if (step === "research") {
    if (/^(?:(?:looks good|yes)(?: but| and)? )?(?:stop after research|research only)$/.test(answer)) return "research-only";
    if (assent || /^(?:yes )?(?:start (?:local )?research|the brief looks good|the brief is right)$/.test(answer)) return "research";
  } else if (step === "create") {
    if (assent || /^(?:yes )?(?:create (?:it|the plan|this board plan|the spec)|the flow looks good|your judgment)$/.test(answer)) return "create";
  } else if ((assent && answer !== "ship it") || answer === "review " + spec || /^(?:yes )?(?:review it|start (?:the )?(?:independent |fresh |local )?review)$/.test(answer)) return "review";
}

export function createOffer(spec: string) {
  return "Ready to write " + spec + " here from the brief and research, or stop here?";
}
