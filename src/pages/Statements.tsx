import { useEffect, useState } from "react";
import { AlertTriangle, FileText, Trash2, Upload, X } from "lucide-react";
import { Account, db, Statement } from "../lib/db";
import { Entry, coverage, formatRange, todayIso } from "../lib/coverage";
import { StatementUploader } from "../components/StatementUploader";
import { Card, CardTitle, EmptyState, PageHeader, buttonGhost, buttonPrimary } from "../components/ui";

const formatDate = (iso: string) =>
  new Date(`${iso}T00:00:00`).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });

export function Statements({ accounts }: { accounts: Account[] }) {
  const [statements, setStatements] = useState<Statement[] | null>(null);
  const [uploading, setUploading] = useState(false);
  const [confirming, setConfirming] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = () => db.getStatements().then(setStatements, (e) => setError(String(e.message ?? e)));
  useEffect(() => {
    load();
  }, []);

  const remove = async (id: number) => {
    setConfirming(null);
    setNotice(null);
    try {
      const { unlinked_shared } = await db.deleteStatement(id);
      if (unlinked_shared.length > 0) {
        setNotice(
          `${unlinked_shared.map((e) => `“${e.description}”`).join(", ")} ${unlinked_shared.length === 1 ? "is" : "are"} ` +
            "unlinked from their Purchases. Link them again on Links once you import the statement again."
        );
      }
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  // One card per Account; its history newest first, with Gaps and Overlaps in place.
  const accountsCoverage = statements ? coverage(accounts, statements, todayIso()) : [];
  const showUploader = uploading || statements?.length === 0;

  return (
    <div>
      <PageHeader
        title="Statements"
        subtitle="Each account's statements, newest first, with any days missing or covered twice."
        actions={
          !showUploader && (
            <button className={buttonPrimary} onClick={() => setUploading(true)}>
              <Upload size={15} /> Upload statement
            </button>
          )
        }
      />

      {error && <p className="mb-4 text-sm text-red-600 dark:text-red-400">{error}</p>}
      {notice && <p className="mb-4 text-sm text-amber-800 dark:text-amber-300">{notice}</p>}

      {showUploader && (
        <Card className="p-6 mb-6 max-w-2xl">
          <CardTitle
            actions={
              statements && statements.length > 0 && (
                <button className={buttonGhost} onClick={() => setUploading(false)} aria-label="Close">
                  <X size={15} />
                </button>
              )
            }
          >
            Upload statement
          </CardTitle>
          <StatementUploader accounts={accounts} onImported={load} />
        </Card>
      )}

      {statements && statements.length === 0 && !showUploader && (
        <Card>
          <EmptyState icon={<FileText size={36} />} title="No statements yet" />
        </Card>
      )}

      <div className="space-y-5">
        {statements && statements.length > 0 && accountsCoverage.map(({ account, entries, latestEnd, stale }) => (
          <Card key={account.id} className="p-5">
            <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="text-lg font-semibold text-ink">{account.name}</h2>
              {latestEnd && <span className="text-sm text-muted">Up to {formatDate(latestEnd)}</span>}
            </div>
            <ul className="space-y-2">
              {latestEnd === null && (
                <Notice tone="muted">No statements yet. Upload one to see this account's spending.</Notice>
              )}
              {stale && latestEnd && (
                <Notice tone="amber">Nothing since {formatDate(latestEnd)}. Upload the statements after it.</Notice>
              )}
              {[...entries].reverse().map((entry) =>
                entry.kind === "statement" ? (
                  <StatementRow key={entry.statement.id} statement={entry.statement}
                    confirming={confirming === entry.statement.id}
                    onConfirm={() => setConfirming(entry.statement.id)}
                    onCancel={() => setConfirming(null)}
                    onDelete={() => remove(entry.statement.id)} />
                ) : (
                  <BetweenRow key={`${entry.kind}-${entry.start}`} entry={entry} />
                )
              )}
            </ul>
          </Card>
        ))}
      </div>
    </div>
  );
}

function StatementRow({ statement: s, confirming, onConfirm, onCancel, onDelete }: {
  statement: Statement;
  confirming: boolean;
  onConfirm: () => void;
  onCancel: () => void;
  onDelete: () => void;
}) {
  return (
    <li id={`statement-${s.id}`} className="flex flex-wrap items-center gap-3 rounded-xl border border-line px-4 py-3">
      <div className="min-w-0 flex-1">
        <p className="truncate font-medium text-ink">{formatRange(s.period_start, s.period_end)}</p>
        <p className="truncate text-sm text-muted">
          {s.file_name ?? "Statement"} · {s.transactions} transaction{s.transactions === 1 ? "" : "s"}
        </p>
      </div>
      {confirming ? (
        <span className="flex flex-wrap items-center gap-2 text-sm">
          <span className="text-muted">
            Delete it and its transactions?
            {s.linked_shared > 0 &&
              ` ${s.linked_shared} shared expense${s.linked_shared === 1 ? "" : "s"} will be unlinked.`}
          </span>
          <button onClick={onDelete} className="rounded-md bg-red-600 px-2.5 py-1 font-medium text-white hover:bg-red-700">
            Delete
          </button>
          <button onClick={onCancel} className="rounded-md px-2.5 py-1 text-ink-soft hover:bg-surface-muted">
            Cancel
          </button>
        </span>
      ) : (
        <button
          onClick={onConfirm}
          className="rounded-md p-1.5 text-faint hover:bg-surface-muted hover:text-red-600 dark:hover:text-red-400"
          aria-label={`Delete ${s.file_name ?? "statement"}`}
          title="Delete statement"
        >
          <Trash2 size={16} />
        </button>
      )}
    </li>
  );
}

/** A Gap or Overlap between two Statements (see GLOSSARY.md). */
function BetweenRow({ entry }: { entry: Exclude<Entry, { kind: "statement" }> }) {
  return entry.kind === "gap" ? (
    <Notice tone="red">
      <span className="font-medium">Gap:</span> no statement for {formatRange(entry.start, entry.end)}.
    </Notice>
  ) : (
    <Notice tone="amber">
      <span className="font-medium">Overlap:</span> two statements both cover {formatRange(entry.start, entry.end)}, so
      transactions on those days may be counted twice. Delete the one you don't want.
    </Notice>
  );
}

const NOTICE = {
  red: "border-red-300 bg-red-50 text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300",
  amber: "border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-300",
  muted: "border-line text-muted",
};

function Notice({ tone, children }: { tone: keyof typeof NOTICE; children: React.ReactNode }) {
  return (
    <li className={`flex items-start gap-2.5 rounded-xl border border-dashed px-4 py-2.5 text-sm ${NOTICE[tone]}`}>
      {tone !== "muted" && <AlertTriangle size={16} className="mt-0.5 shrink-0" />}
      <span>{children}</span>
    </li>
  );
}
