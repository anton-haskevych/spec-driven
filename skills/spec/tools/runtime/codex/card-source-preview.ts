import { contactDetailsIn } from "../../cards/contact";
import { managedSourcePlan, pinnedCardProblem } from "../../cards/intents";
import { cardDocPath, isCardId } from "../../cards/paths";
import { resolveAssignee } from "../../cards/people";
import { openCard, updateCardPlan } from "../../cards/plans";
import { canonicalSource, type SourceDoc } from "../../cards/source-doc";
import { fieldsOf } from "../../commands/card/edit";
import { fullCommit } from "../../core/commit";
import { FIELD_FLAGS, QUOTE_FLAGS } from "../../commands/card/flags";
import { parseFlags } from "../../commands/phase/args";
import type { Git } from "../../core/git";
import { isOffered } from "../../core/people";
import { parseRef } from "../../graph/relations";
import { SPEC_NAME } from "../../launch/title";
import { terminalWord } from "../../launch/request";
import { validateRecordDoc } from "../../plan/kinds";
import { readWritablePlan } from "../../plan/state-source";
import { loadSettings } from "../../playbook/settings";
import { RECORD_LAYOUT } from "../../record/layout";
import { gitRecordPort } from "../../record/ref";
import { openRecordView, type RecordView } from "../../record/view";
import { treeFolder } from "../../sessions/facts";
import { readSessionDoc, sameActor, sessionDocPath } from "../../sessions/session-doc";
import { clearQueue } from "./field-request-guard";
import type { CardScope } from "./paired-cards";

export const sourceAnswer = "Yes, add this source";
const digest = (value: unknown) => Bun.CryptoHasher.hash("sha256", JSON.stringify(value), "hex");

export function parseCardSource(argv: readonly string[]): SourceDoc | undefined {
  if (!Array.isArray(argv) || argv.length > 17 || argv[0] !== "card" || argv[1] !== "source" || !isCardId(argv[2])
    || argv.some(arg => typeof arg !== "string" || !arg.isWellFormed() || Buffer.byteLength(arg) > 8192)) return;
  const flags = parseFlags(argv.slice(3), { ...QUOTE_FLAGS, role: { type: "string" } });
  if (!flags || flags.positionals.length || argv.length !== 3 + Object.keys(flags.values).length * 2) return;
  const { quote, app, at, ref, person, role = "mention", "ref-url": refUrl } = flags.values;
  if (!quote || !app || !at || !ref || (role !== "mention" && role !== "evidence")
    || !terminalWord(quote.replaceAll("\n", " ")) || ![app, ref, at].every(terminalWord)
    || (person !== undefined && (!terminalWord(person) || contactDetailsIn(person).length))) return;
  if (refUrl !== undefined) {
    if (!terminalWord(refUrl) || !URL.canParse(refUrl)) return;
    const url = new URL(refUrl);
    if (!["https:", "http:"].includes(url.protocol) || url.username || url.password) return;
  }
  const source = { card: argv[2], role, app, occurredAt: at, ref, quote, ...(person && { person }), ...(refUrl && { refUrl }) };
  return canonicalSource(source);
}

interface SourceWriter {
  base: Omit<CardScope, "operation" | "prior">;
  generation: string;
  git: Git;
  pin: { branch: string; originalTurn: string };
}

export function sourceTarget(writer: SourceWriter, { card: id }: Pick<SourceDoc, "card">, view: RecordView) {
  const { base, git, pin } = writer;
  const { cwd, holder } = base;
  const settings = loadSettings(cwd);
  if (!settings.board.record || settings.docs !== "main") return;
  const path = cardDocPath(id);
  const card = openCard(view, id);
  const cardVersion = view.version(path);
  if (!cardVersion || typeof card === "string") return;
  if (card.assignee) {
    const assigned = resolveAssignee(holder.user, settings.board.people);
    if ("refused" in assigned || assigned.name !== card.assignee) return;
  }
  const actor = { ref: base.own, host: holder.host };
  const stamp = readSessionDoc(view.doc(sessionDocPath(actor.ref))).doc;
  if (!stamp?.spec || !SPEC_NAME.test(stamp.spec) || !sameActor(stamp, actor) || stamp.who !== holder.user
    || stamp.tree !== treeFolder(git, cwd) || "refs/heads/" + stamp.branch !== pin.branch) return;
  const planning = base.runtime === "claude";
  if (planning ? stamp.mode !== "prep" && stamp.mode !== "create" : stamp.mode !== "execute") return;
  if (planning && card.coveredBy.length && !card.coveredBy.some(ref => parseRef(ref).target === stamp.spec)) return;
  const plan = readWritablePlan(view, stamp.spec);
  if (!plan) {
    if (!planning || stamp.planVersion !== undefined || view.paths().some(path => path.startsWith("specs/" + stamp.spec + "/"))) return;
  } else if (plan.spec.layout !== RECORD_LAYOUT || !isOffered(plan.spec.owner, holder.user)
      || stamp.planVersion !== plan.spec.planVersion) return;
  return { path, card, cardVersion, actor, stamp };
}

function currentCard(writer: SourceWriter, id: string) {
  const { base: { common }, git } = writer;
  if (!clearQueue(common)) return;
  const port = gitRecordPort(git);
  const tip = port?.fetchTip();
  if (!port || tip?.kind !== "at") return;
  const opened = openRecordView(port, tip);
  if (!opened.ok) return;
  const view = opened.value;
  const target = sourceTarget(writer, { card: id }, view);
  if (target) return { ...target, tip, view };
}

export function sourceProposal(writer: SourceWriter, source: SourceDoc) {
  const target = currentCard(writer, source.card);
  if (!target) return;
  const { base, pin } = writer;
  const { cwd, holder } = base;
  const { tip, view } = target;
  const { path, card, cardVersion, actor, stamp } = target;
  const operation = { action: "card-source", generation: writer.generation, expectedTip: tip.sha, source, cardVersion } as const;
  const change = managedSourcePlan({ ...operation, actor })(view);
  if (!("ops" in change) || change.ops.length !== 1) return;
  const [op] = change.ops;
  if (op?.op !== "create" || view.version(op.path) || validateRecordDoc(op.path, op.doc).length) return;
  const scope: CardScope = { ...base, operation, prior: view.doc(path) };
  const fingerprint = digest([pin, { ...scope, selectionId: pin.originalTurn }, op]);
  const question = () => [
    "Add one " + source.role + " to " + source.card + " " + JSON.stringify(card.title) + "?",
    "As " + JSON.stringify(holder.user) + " in " + JSON.stringify(cwd) + ". Keep the " + stamp.mode + " registration for " + JSON.stringify(stamp.spec) + ".",
    ...(base.runtime === "claude" && stamp.title ? ["Session title " + JSON.stringify(stamp.title)] : []),
    "New source " + JSON.stringify(source),
    "Keep the card, original quote and every existing source unchanged. If the send fails, the source may remain pending locally.",
    "Board " + tip.sha,
    'Reply exactly "' + sourceAnswer + '" to confirm.',
  ].join("\n\n");
  return { scope, operation, question, receipt: fingerprint };
}

export function parseCardUpdate(argv: readonly string[]) {
  const [mode, action, id] = argv;
  if (mode !== "card" || action !== "update" || !isCardId(id) || argv.length > 19
    || argv.some(arg => typeof arg !== "string" || !arg.isWellFormed() || !terminalWord(arg) || Buffer.byteLength(arg) > 4096)) return;
  const flags = parseFlags(argv.slice(3), { ...FIELD_FLAGS, "if-version": { type: "string" } });
  if (!flags || flags.positionals.length || argv.length !== 3 + Object.keys(flags.values).length * 2) return;
  const version = flags.values["if-version"];
  if (version !== undefined && !fullCommit(version)) return;
  if (Object.keys(flags.values).some(key => key !== "if-version")) return { id, flags, version };
}

export function updateProposal(writer: SourceWriter, update: NonNullable<ReturnType<typeof parseCardUpdate>>) {
  const { id, flags, version } = update;
  const target = currentCard(writer, id);
  if (!target || (version && version !== target.cardVersion)) return;
  const { cardVersion, path, tip, view } = target;
  const { base, pin, generation } = writer;
  if (pinnedCardProblem(view, id, cardVersion, tip.sha)) return;
  const fields = fieldsOf(flags, loadSettings(base.cwd).board.people);
  if (typeof fields === "string" || !Object.keys(fields).length) return;
  const change = updateCardPlan({ id, fields, ifVersion: cardVersion })(view);
  if (!("ops" in change)) return;
  const operation = { action: "card-update", generation, expectedTip: tip.sha, id, cardVersion, fields } as const;
  const scope: CardScope = { ...base, operation, prior: view.doc(path) };
  const receipt = digest([pin, { ...scope, selectionId: pin.originalTurn }, change.ops]);
  return { scope, operation, receipt };
}
