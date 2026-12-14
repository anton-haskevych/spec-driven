import { isDeepStrictEqual } from "node:util";
import { coveredPhases } from "../../cards/attention";
import { readCards, readSourceEntries } from "../../cards/read";
import { claimOriginKey } from "../../claims/managed-store";
import { validClaimSha } from "../../claims/remote-documents";
import { snapshotArgs } from "../../commands/page";
import { gitAt } from "../../core/git";
import { listSpecs } from "../../core/spec-folders";
import { localPageEvidence } from "../../page/managed";
import { exportSource } from "../../plan/export-source";
import { NETWORK } from "../../core/remote-push";
import { systemRunner } from "../../core/run";
import { pageCards } from "../../page/cards";
import { esc } from "../../page/marks";
import { squareOf } from "../../page/phases";
import { pageQuestions } from "../../page/questions";
import { validateRecordDoc } from "../../plan/kinds";
import { phaseStage } from "../../plan/phase-stage";
import { phaseDocDone, readWritablePlan } from "../../plan/state-source";
import { loadSettings } from "../../playbook/settings";
import { questionRows } from "../../questions/list";
import { RECORD_LAYOUT, RECORD_REF } from "../../record/layout";
import { gitRecordPort } from "../../record/ref";
import { readRecordSnapshot, recordLayout, type RecordView } from "../../record/view";
import type { CodexInstallationReader } from "./installation";
import { pageSummary } from "./page-summary";
import { nativeRecordReader } from "./record-status";

type Reader = NonNullable<Awaited<ReturnType<typeof nativeRecordReader>>>;
const unavailable = { ok: false, reason: "No verified board snapshot for this checkout. Check record status and refresh the local board." } as const;

export function published(reader: Reader) {
  if (reader.report.origin !== "configured") return;
  const result = gitAt(reader.cwd, systemRunner).run(["ls-remote", "--refs", "--exit-code", "origin", RECORD_REF],
    { ...NETWORK, timeoutMs: 3000, env: { ...NETWORK.env, GIT_OPTIONAL_LOCKS: "0", GIT_NO_LAZY_FETCH: "1" } });
  if (result.code === 2 && !result.stdout) return null;
  if (result.code || result.stderr) return;
  const [sha] = result.stdout.split("\t");
  if (!sha || !validClaimSha(sha) || result.stdout !== sha + "\t" + RECORD_REF + "\n") throw Error("ambiguous board");
  return sha;
}

function planRows(view: RecordView, plans: Map<string, NonNullable<ReturnType<typeof readWritablePlan>>>, cwd: string) {
  const folders = () => {
    try { return listSpecs(cwd); } catch { return []; }
  };
  const before = folders();
  const read = (dirs: typeof before, spec: string) => {
    const matches = dirs.filter(folder => folder.name === spec);
    const plan = plans.get(spec);
    if (plan && matches.length === 1 && matches[0]) return exportSource(matches[0].dir, plan);
  };
  const files = new Map([...plans.keys()].map(spec => [spec, read(before, spec)]));
  return () => {
    const after = folders();
    return [...plans].map(([spec, plan]) => {
      const source = files.get(spec);
      const stable = source && isDeepStrictEqual(source, read(after, spec));
      const detail = localPageEvidence(view, { spec, files: stable ? source : undefined });
      if (!detail) throw Error("invalid joined plan");
      return {
        ...detail, version: plan.spec.planVersion, recordedOwner: plan.spec.owner ?? null, focus: plan.spec.focus,
        done: plan.phases.filter(phaseDocDone).length, total: plan.phases.length,
      };
    });
  };
}

function pageData(view: RecordView, { cwd, now }: Reader, card?: string) {
  const paths = view.paths();
  if (recordLayout(view) !== RECORD_LAYOUT || paths.some(path =>
    /^(cards|sources|specs)\//.test(path) && validateRecordDoc(path, view.doc(path)).length)) return;
  const plans = new Map<string, NonNullable<ReturnType<typeof readWritablePlan>>>();
  for (const path of paths) {
    const spec = /^specs\/([^/]+)\/spec\.json$/.exec(path)?.[1];
    if (!spec) continue;
    const plan = readWritablePlan(view, spec);
    if (!plan || plan.spec.layout !== RECORD_LAYOUT) return;
    plans.set(spec, plan);
  }
  const questions = pageQuestions(questionRows(view));
  const rows = pageCards({
    docs: readCards(view).filter(doc => !card || doc.id === card),
    sources: id => readSourceEntries(view, id).map(entry => entry.doc),
    phasesOf: ref => coveredPhases(ref, name => plans.get(name)?.phases.map(phase => {
      const stage = phaseStage(phase, undefined, false);
      return { id: phase.id, stage, finished: stage === "done" || stage === "deployed" };
    })).map(({ spec, phase }) => ({ spec, id: phase.id, stage: phase.stage, square: squareOf(phase.stage, false),
      title: plans.get(spec)?.phases.find(p => p.id === phase.id)?.title })),
    sessions: [], questions, now,
  });
  const cards = rows.map(({ sessions, who, copy, assignee, ...row }) => ({ ...row, recordedAssignee: assignee ?? null }));
  const specs = card ? () => [] : planRows(view, plans, cwd);
  return () => ({ cards, specs: specs(), questions });
}

type Data = ReturnType<NonNullable<ReturnType<typeof pageData>>>;

function planLines(p: Data["specs"][number]) {
  const paths = p.export;
  return [
    p.spec + " · v" + p.version + " · Recorded owner " + (p.recordedOwner ?? "unset")
      + " · " + p.done + "/" + p.total + " phases complete" + (p.focus ? " · " + p.focus : ""),
    ...p.recordedPrs.map(pr => "Recorded PR " + (pr.number ? "#" + pr.number : pr.group)
      + " · " + pr.state + " · " + pr.branch + (pr.headRefOid ? " at " + pr.headRefOid : "")),
    ...(paths ? ["Local export preview · changed " + (paths.changed.join(", ") || "none")
      + " · missing or unsafe " + (paths.missing.join(", ") || "none")] : ["Export preview unavailable"]),
  ];
}

function render(data: Data, snapshot: { label: string; warnings: string[]; queue: { n: number; owner: string | null; status: string }[] | null },
  card?: string) {
  const items = (texts: string[]) => texts.map(text => "<p>" + esc(text) + "</p>").join("");
  const cards = data.cards.map(row => [
    "<article><h2>" + esc(row.id + " · " + row.title) + "</h2>",
    items([row.status + " · " + row.commitment + " · Recorded assignee " + (row.recordedAssignee ?? "unset"),
      ...row.phases.map(p => p.spec + "#" + p.id + " · " + (p.title ?? "") + " · " + p.stage),
      ...(row.origin ? [row.origin.quote] : []), ...(row.question ? ["Open question · " + row.question.question] : [])]),
    "</article>",
  ].join("")).join("");
  const plans = data.specs.flatMap(planLines);
  const questions = data.questions.map(q => q.id + " · " + q.about + " · " + q.question
    + (q.recommend ? " · Recommendation " + q.recommend : ""));
  const local = snapshot.queue?.map(row => "#" + row.n + " · " + (row.owner ?? "unverified owner") + " · " + row.status);
  return [
    '<!doctype html><html lang="en"><head><meta charset="utf-8">',
    '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; base-uri \'none\'; form-action \'none\'">',
    '<title>Board snapshot</title><style>body{font:16px/1.45 system-ui;max-width:54rem;margin:3rem auto;padding:0 1rem}article{border-top:1px solid #aaa}p{white-space:pre-wrap;overflow-wrap:anywhere}</style></head><body>',
    "<h1>Board snapshot</h1>", items([snapshot.label, ...snapshot.warnings]), items(local ?? []),
    ...(card ? [] : ["<h2>Joined plans</h2>", items(plans), ...(questions.length ? ["<h2>Open questions</h2>", items(questions)] : []),
      "<h2>Cards</h2>"]), cards, "</body></html>",
  ].join("");
}

export async function runPageRequest(argv: readonly string[], catalog?: CodexInstallationReader, read = nativeRecordReader) {
  try {
    if (argv[0] !== "page" || argv.length > 4) return unavailable;
    const summary = isDeepStrictEqual(argv, ["page", "summary"]);
    const request = summary ? { local: true, json: true, card: undefined } : snapshotArgs(argv.slice(1));
    if (!request) return { ok: false, reason: "Use page [<card>] [--json] [--local]." } as const;
    const { local, card, json } = request;
    const reader = await read(argv.join(" "), catalog);
    if (!reader || !loadSettings(reader.cwd).board.record) return unavailable;
    const { git, cwd, now, report } = reader;
    if (summary && report.origin !== "configured") return unavailable;
    const origin = claimOriginKey(git);
    const port = gitRecordPort(git);
    const advertised = local ? undefined : published(reader);
    if (!port || advertised === null) return unavailable;
    const object = advertised && git.out(["cat-file", "-t", advertised]);
    const live = !!(object && object.ok && object.value === "commit");
    const tip = live ? advertised : report.tip;
    if (!tip) return unavailable;
    const loaded = readRecordSnapshot(port, tip);
    if (!loaded.ok) return unavailable;
    const project = summary ? pageSummary(loaded.value, report.pending) : pageData(loaded.value, reader, card);
    if (!project || !await reader.current() || !isDeepStrictEqual(origin, claimOriginKey(git))
      || (live && published(reader) !== tip) || !loadSettings(cwd).board.record) return unavailable;
    if ("lines" in project) return { ok: true, value: JSON.stringify(project) } as const;
    const data = project();
    const queue = report.queue?.map(({ n, owner, status }) => ({ n, owner, status })) ?? null;
    const warnings = [
      "Read only. Session activity, claims and PR status were not queried.",
      ...(!live ? ["Cached assignments and progress may be stale."] : []),
      ...(advertised && !live ? ["Origin has a different board at " + advertised + ". Refresh the local board."] : []),
      ...(queue === null ? ["Local queue unavailable or busy."] : queue.length
        ? [queue.length + " local pending " + (queue.length === 1 ? "entry" : "entries") + " listed separately from recorded values."] : []),
    ];
    const snapshot = { readOnly: true, coverage: "skipped", generatedAt: now.toISOString(), record: live ? "published" : "cached", cached: !live,
      tip, pending: report.pending, queue, warnings, label: (live ? "Published board" : local ? "Local cached board" : "Cached board") + " at " + tip };
    if (card && !data.cards.length) {
      const error = "no card " + card + " on the board";
      return json ? { ok: true, value: JSON.stringify({ card: null, error, snapshot }, null, 2) } as const
        : { ok: false, reason: error } as const;
    }
    const value = json ? JSON.stringify(card ? { card: data.cards[0], snapshot } : { page: data, snapshot }, null, 2)
      : render(data, snapshot, card);
    return { ok: true, value } as const;
  } catch { return unavailable; }
}

if (import.meta.main) {
  const result = await runPageRequest(Bun.argv.slice(2));
  if (result.ok) console.log(result.value);
  else {
    console.error(result.reason);
    process.exitCode = 1;
  }
}
