import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, X } from "lucide-react";
import { Kind, StatementPreview, StatementReview as Review } from "../lib/db";
import { formatMoney, hasCategory, useReference } from "../lib/reference";
import { dayLabel } from "../lib/month";
import { formatRange } from "../lib/coverage";
import { buttonGhost, buttonPrimary } from "./ui";

interface Line {
  keep: boolean;
  kind: Kind;
  category: string | null;
}

/** Totals of the kept lines, to check against the totals printed on the Statement. */
export const totals = (preview: StatementPreview, lines: Line[]) =>
  preview.lines.reduce(
    (t, l, i) => {
      if (!lines[i].keep) return t;
      return l.direction === "out" ? { ...t, out: t.out + l.amount_cents } : { ...t, in: t.in + l.amount_cents };
    },
    { out: 0, in: 0 }
  );

/** What to send: lines left out, and every kept line's kind and Category. */
export const reviewOf = (preview: StatementPreview, lines: Line[]): Review => ({
  fingerprint: preview.fingerprint,
  skip: lines.flatMap((l, i) => (l.keep ? [] : [i])),
  changes: Object.fromEntries(lines.flatMap((l, i) => (l.keep ? [[String(i), [l.kind, l.category]]] : []))),
});

/** Check a Statement before saving it: fix a kind or Category, or leave out a misread line. */
export function StatementReview({ preview, accountName, saving, onSave, onCancel }: {
  preview: StatementPreview;
  accountName: string;
  saving: boolean;
  onSave: (review: Review) => void;
  onCancel: () => void;
}) {
  const reference = useReference();
  const [lines, setLines] = useState<Line[]>(() =>
    preview.lines.map((l) => ({ keep: true, kind: l.kind, category: l.category }))
  );
  const kept = lines.filter((l) => l.keep).length;
  const sum = useMemo(() => totals(preview, lines), [preview, lines]);
  const changed = lines.filter(
    (l, i) => !l.keep || l.kind !== preview.lines[i].kind || l.category !== preview.lines[i].category
  ).length;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !saving && onCancel();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [saving, onCancel]);

  const set = (i: number, change: Partial<Line>) =>
    setLines((all) =>
      all.map((l, n) => {
        if (n !== i) return l;
        const next = { ...l, ...change };
        // A kind without a Category drops it; one with a Category needs one.
        if (change.kind) next.category = hasCategory(reference, change.kind) ? l.category ?? "Other" : null;
        return next;
      })
    );

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/40 p-4 sm:p-8" role="dialog"
      aria-modal="true" aria-label="Review statement">
      <div className="w-full max-w-5xl rounded-2xl border border-line bg-surface shadow-xl">
        <div className="flex items-start gap-4 border-b border-line px-6 py-4">
          <div className="min-w-0 flex-1">
            <h2 className="text-lg font-semibold text-ink">Review before saving</h2>
            <p className="text-sm text-muted">
              {accountName} · {formatRange(preview.period_start, preview.period_end)} · {preview.lines.length} lines read.
              Fix a kind or Category, or untick a line that was misread.
            </p>
          </div>
          <button className="rounded-md p-1 text-faint hover:text-ink" onClick={onCancel} disabled={saving} aria-label="Cancel">
            <X size={18} />
          </button>
        </div>

        {(preview.replaces || preview.overlaps.length > 0) && (
          <div className="space-y-1 border-b border-line bg-amber-50 px-6 py-3 text-sm text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
            {preview.replaces && (
              <p className="flex gap-2">
                <AlertTriangle size={16} className="mt-0.5 shrink-0" />
                This period is already saved{preview.replaces.file_name ? ` from ${preview.replaces.file_name}` : ""}. Saving replaces
                it; your earlier edits are shown below and kept.
              </p>
            )}
            {preview.overlaps.map((o) => (
              <p key={o.statement_id} className="flex gap-2">
                <AlertTriangle size={16} className="mt-0.5 shrink-0" />
                Overlaps {o.file_name ?? "another statement"} on {formatRange(o.overlap_start, o.overlap_end)}, so those days may count twice.
              </p>
            ))}
          </div>
        )}

        <div className="max-h-[60vh] overflow-y-auto">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-surface-muted text-left text-xs text-muted">
              <tr>
                <th className="w-10 px-4 py-2 font-medium">
                  <input type="checkbox" aria-label="Keep every line" checked={kept === lines.length}
                    onChange={(e) => setLines((all) => all.map((l) => ({ ...l, keep: e.target.checked })))} />
                </th>
                <th className="px-2 py-2 font-medium">Date</th>
                <th className="px-2 py-2 font-medium">Description</th>
                <th className="px-2 py-2 font-medium">Kind</th>
                <th className="px-2 py-2 font-medium">Category</th>
                <th className="px-4 py-2 text-right font-medium">Amount</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {preview.lines.map((l, i) => {
                const line = lines[i];
                const kindChanged = line.kind !== l.kind;
                const categoryChanged = line.category !== l.category;
                const differs = kindChanged || categoryChanged;
                return (
                  <tr key={i} className={line.keep ? "" : "opacity-45"}>
                    <td className="px-4 py-1.5">
                      <input type="checkbox" checked={line.keep} onChange={(e) => set(i, { keep: e.target.checked })}
                        aria-label={`Keep ${l.description}`} />
                    </td>
                    <td className="whitespace-nowrap px-2 py-1.5 tabular-nums text-muted" title={l.date}>{dayLabel(l.date)}</td>
                    <td className={`px-2 py-1.5 text-ink ${line.keep ? "" : "line-through"}`}>
                      {l.description}
                      {l.edited && !differs && <span className="ml-2 text-xs text-faint" title="From your earlier edit">edited</span>}
                    </td>
                    <td className="px-2 py-1.5">
                      <select className={`w-40 rounded-md border bg-surface px-2 py-1 text-sm ${kindChanged ? "border-amber-500" : "border-line"}`}
                        value={line.kind} disabled={!line.keep} aria-label={`Kind of ${l.description}`}
                        onChange={(e) => set(i, { kind: e.target.value as Kind })}>
                        {reference?.kinds.map((k) => <option key={k.id} value={k.id}>{k.name}</option>)}
                      </select>
                    </td>
                    <td className="px-2 py-1.5">
                      {line.category === null ? (
                        <span className="text-faint">—</span>
                      ) : (
                        <select className={`w-40 rounded-md border bg-surface px-2 py-1 text-sm ${categoryChanged ? "border-amber-500" : "border-line"}`}
                          value={line.category} disabled={!line.keep} aria-label={`Category of ${l.description}`}
                          onChange={(e) => set(i, { category: e.target.value })}>
                          {reference?.categories.map((c) => <option key={c} value={c}>{c}</option>)}
                        </select>
                      )}
                    </td>
                    <td className={`whitespace-nowrap px-4 py-1.5 text-right font-medium tabular-nums ${
                      l.direction === "in" ? "text-emerald-700 dark:text-emerald-400" : "text-ink"}`}>
                      {l.direction === "in" ? "+" : ""}{formatMoney(l.amount_cents)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {preview.rejected.length > 0 && (
          <details className="border-t border-line px-6 py-3 text-sm text-ink-soft">
            <summary className="cursor-pointer">{preview.rejected.length} line(s) couldn't be read and will be skipped</summary>
            <ul className="mt-1 space-y-1 font-mono text-xs">
              {preview.rejected.map((r, i) => <li key={i}>{r.line} <span className="text-muted">— {r.reason}</span></li>)}
            </ul>
          </details>
        )}

        <div className="flex flex-wrap items-center gap-3 border-t border-line px-6 py-4">
          <p className="flex-1 text-sm text-muted">
            Money out <span className="font-medium tabular-nums text-ink">{formatMoney(sum.out)}</span> · Money in{" "}
            <span className="font-medium tabular-nums text-ink">{formatMoney(sum.in)}</span>
            <span className="hidden sm:inline"> · compare with the totals printed on the statement</span>
            {changed > 0 && <> · {changed} change{changed === 1 ? "" : "s"}</>}
          </p>
          <button className={buttonGhost} onClick={onCancel} disabled={saving}>Cancel</button>
          <button className={buttonPrimary} onClick={() => onSave(reviewOf(preview, lines))} disabled={saving || kept === 0}>
            {saving ? "Saving…" : `Save ${kept} transaction${kept === 1 ? "" : "s"}`}
          </button>
        </div>
      </div>
    </div>
  );
}
