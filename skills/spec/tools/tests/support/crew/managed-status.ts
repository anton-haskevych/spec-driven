import type { CrewCheck } from "./managed-check";
import { reservationOf } from "../../../crew/reservations-document";
import type { WorkerReservation } from "../../../crew/worker-ownership";

function label({ target, source }: Pick<WorkerReservation, "target" | "source">) {
  const unit = target.kind === "execute" ? "phase" : "PR group";
  return target.spec + " " + unit + " " + target.id + " (" + source.runtime + ")";
}

function quoted(text: string) {
  return JSON.stringify(text).replace(/[\u007f-\u009f\u2028-\u202e\u2066-\u2069]/g,
    c => "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0"));
}

export function crewStatusReport(spec: string, check: CrewCheck) {
  const lines = [spec + " crew · " + check.state + " · " + check.kind];
  for (const row of check.workers) {
    const reservation = reservationOf(row.worker);
    lines.push("Slot " + reservation.slot + " held · " + label(reservation) + " · " + row.kind);
    if (row.kind === "reconcile") {
      lines.push("  Worker status uncertain. Keep this slot held.");
      continue;
    }
    const q = row.question;
    if (!q) {
      if (row.kind === "attention") lines.push("  " + row.reason);
      if (row.kind === "close-out") lines.push("  Close-out " + row.verdict.kind);
      continue;
    }
    lines.push("  Board " + q.kind + " " + q.id + (q.task ? " · task " + q.task : ""), "    " + quoted(q.question));
    if (!q.preview) {
      lines.push("  Verify the original writer and current question before answering.");
      continue;
    }
    const { preview } = q;
    const request = preview.host === "codex" ? preview.request.join(" ")
      : [preview.request.action, preview.request.spec, preview.request.phase].join(" ");
    lines.push("  Preview in the original registered " + (preview.host === "codex" ? "Codex" : "Claude")
      + " session with " + quoted(request) + ". Wait for the user's separate reply.");
  }
  for (const review of check.reviews) lines.push("Review held · " + review.spec + " PR #" + review.number + " · " + review.reason);
  for (const offer of check.offers) lines.push("Eligible · " + label(offer.request) + (offer.hold ? " · hold" : ""));
  if (!check.offers.length) lines.push("No eligible starts in this check.");
  lines.push("Read only. No answers, launches or slot releases.");
  return lines.join("\n");
}
