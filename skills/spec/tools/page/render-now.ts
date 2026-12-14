import { coverStrip, disc, due, esc, pri, sessionChip, since } from "./marks";
import type { NeedRow, PageCard, PageModel, PageQuestion } from "./model";
import { isMine } from "./needs";
import { personOf } from "./people";

const NEEDS_SHOWN = 3;

export function nowView(model: PageModel, now: Date): string {
  return [needsBlock(model, now), sessionsLane(model, now), movingLane(model, now), finishedToday(model, now)].join("");
}

export function snapshotNow(model: PageModel, now: Date): string {
  const rows = model.needs.rows.map(({ question, ...row }) => row);
  const needs = needsBlock({ ...model, needs: { ...model.needs, rows } }, now);
  const sessions = model.sessions.length ? sessionsLane(model, now) : "";
  return needs + sessions + movingLane(model, now, true) + finishedToday(model, now);
}

// The count is the viewer's rows, so the box lists those (shown + "N more"); other people's rows fold apart.
function needsBlock(model: PageModel, now: Date): string {
  const mine = model.needs.rows.filter((row) => !isOthers(row, model));
  const others = model.needs.rows.filter((row) => isOthers(row, model));
  const shown = mine.slice(0, NEEDS_SHOWN).map((row) => needRow(model, row, now)).join("");
  const more = fold("needs-more", `${mine.length - NEEDS_SHOWN} more`, mine.slice(NEEDS_SHOWN), model, now);
  const theirs = fold("needs-others", `Waiting on others · ${others.length}`, others, model, now, " others");
  const empty = mine.length > 0 ? "" : `<p class="empty">${others.length > 0 ? "Nothing waits on you." : "Nothing waits on anyone."}</p>`;
  return `<div class="needs"><div class="count"><b>${model.needs.mine}</b><span>need you</span>${othersLine(model)}</div><div class="rows">${shown}${more}${empty}${theirs}</div></div>`;
}

function fold(id: string, label: string, rows: readonly NeedRow[], model: PageModel, now: Date, kind = ""): string {
  if (rows.length === 0) return "";
  return `<details class="folded${kind}" data-id="${id}"><summary class="fold">${esc(label)}<i class="chev"></i></summary><div class="rows">${rows.map((row) => needRow(model, row, now)).join("")}</div></details>`;
}

function isOthers(row: NeedRow, model: PageModel): boolean {
  return !isMine(row.owner, model.me);
}

function othersLine(model: PageModel): string {
  const parts = model.needs.others.map(({ person, count }) => `<span class="oc">${disc(model.people, { person, writing: false }, true)}${esc(personOf(model.people, person)?.name ?? person)} ${count}</span>`);
  return parts.length > 0 ? `<small>${parts.join("")}</small>` : "";
}

export function needRow(model: PageModel, row: NeedRow, now: Date): string {
  const late = row.late ? " late" : "";
  const words = `${esc(row.title)}<span>${esc(row.detail)}</span>`;
  const title = row.card ? `<a class="t" href="#${esc(row.card)}" title="Open ${esc(row.card)}">${words}</a>` : `<span class="t">${words}</span>`;
  const age = isOthers(row, model) && row.owner ? `<span class="age">${disc(model.people, { person: row.owner, writing: false }, true)}${esc(row.owner)}</span>` : row.since ? `<span class="age">${since(row.since, now)}</span>` : "";
  return `<div class="ny${late}" data-id="${esc(row.question?.id ?? row.card ?? `${row.kind}:${row.spec ?? ""}`)}" data-kind="${row.kind}"><span class="k">${row.mark}</span>${title}${row.question ? answerForm(row.question) : ""}${age}</div>`;
}

export function answerForm(question: PageQuestion): string {
  const pick = question.recommend ? `<button class="btn pick" type="submit" value="${esc(question.recommend)}" title="recommended">${esc(question.recommend)}</button>` : "";
  return `<form class="acts answer" data-spec="${esc(question.spec)}" data-question="${esc(question.id)}" data-version="${esc(question.version)}">${pick}<input name="own" placeholder="${question.recommend ? "or your words" : "your answer"}" aria-label="Your answer to ${esc(question.id)}"><button class="btn" type="submit" value="">Answer</button><span class="said" aria-live="polite"></span></form>`;
}

function sessionsLane(model: PageModel, now: Date): string {
  const chips = model.sessions.map((session) => sessionChip(model.people, session, now)).join("");
  return `<div class="lane"><div class="h">Sessions <span class="more">${model.sessions.length} in the last day</span></div><div class="fleet">${chips || `<p class="empty">No session wrote to the board today.</p>`}</div></div>`;
}

function movingLane(model: PageModel, now: Date, snapshot = false): string {
  const cards = model.moving.flatMap((id) => model.cards.find((card) => card.id === id) ?? []);
  const tags = snapshot ? [] : [...new Set(cards.flatMap((card) => card.tags))];
  const chips = [`<button class="chip on" type="button" data-filter="">All</button>`, ...tags.map((tag) => `<button class="chip" type="button" data-filter="${esc(tag)}">${esc(tag)}</button>`)].join("");
  const rows = cards.map((card) => cardRow(model, card, now)).join("");
  return `<div class="lane"><div class="h">Moving <span class="more">${cards.length}</span></div>${tags.length > 1 ? `<div class="chips">${chips}</div>` : ""}<div class="slab" id="moving">${rows || `<p class="empty">Nothing is moving.</p>`}</div></div>`;
}

export function cardRow(model: PageModel, card: PageCard, now: Date): string {
  const latest = card.sessions[0];
  const age = latest ? (latest.state === "writing" ? `<span class="age2 now">now</span>` : `<span class="age2">${since(latest.lastWriteAt, now)}</span>`) : `<span class="age2"></span>`;
  const dueChip = card.due.kind === "none" ? "" : due(card.due, true);
  const sub = `<span class="sub">${esc(card.tags.join(", "))}${dueChip}</span>`;
  const p0 = card.priority === "p0" ? " p0" : "";
  return `<a class="row" href="#${esc(card.id)}" data-id="${esc(card.id)}" data-kind="card" data-stage="${card.stage}" data-tags="${esc(card.tags.join("|"))}">${pri(card.priority)}<span class="title${p0}"><b>${esc(card.title)}</b>${sub}</span>${coverStrip(card)}${disc(model.people, card.who[0])}${age}</a>`;
}

function finishedToday(model: PageModel, now: Date): string {
  const cards = model.finishedToday.flatMap((id) => model.cards.find((card) => card.id === id) ?? []);
  if (cards.length === 0) return "";
  return `<details class="folded" data-id="finished-today"><summary class="fold"><i class="sq live"></i>Finished today (${cards.length})<i class="chev"></i></summary><div class="slab">${cards.map((card) => cardRow(model, card, now)).join("")}</div></details>`;
}
