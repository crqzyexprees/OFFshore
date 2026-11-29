import { FormEvent, useEffect, useState } from "react";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { CashPurchase, db } from "../lib/db";
import { formatMoney, useReference } from "../lib/reference";
import { dollars, parseDollars, today } from "../lib/money";
import { dayLabel, monthLabel, thisMonth } from "../lib/month";
import { categoryColor } from "../lib/categories";
import { Card, CardTitle, buttonGhost, buttonPrimary, field } from "./ui";

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** The month's Cash Purchases: Spending on no Statement, entered by hand. */
export function CashPurchases({ month, onChange }: { month: string; onChange: () => void }) {
  const [items, setItems] = useState<CashPurchase[] | null>(null);
  const [editing, setEditing] = useState<number | "new" | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = () => db.getCashPurchases(month).then(setItems, (e) => setError(errorText(e)));
  useEffect(() => {
    setEditing(null);
    load();
  }, [month]);

  const act = async (action: () => Promise<unknown>) => {
    setError(null);
    try {
      await action();
      await load();
      onChange();
      return true;
    } catch (e) {
      setError(errorText(e));
      return false;
    }
  };

  // A new one is dated today in the current month, else the 1st of the month shown.
  const defaultDate = month === thisMonth() ? today() : `${month}-01`;

  return (
    <Card className="p-6 mb-6">
      <CardTitle
        actions={
          editing !== "new" && (
            <button className={buttonGhost} onClick={() => setEditing("new")}>
              <Plus size={15} /> Add cash purchase
            </button>
          )
        }
      >
        Cash purchases
      </CardTitle>
      <p className="-mt-2 mb-3 text-sm text-muted">
        Spending that isn't on any statement, such as cash. It counts toward your spending and Budgets.
      </p>

      {editing === "new" && (
        <CashForm
          initial={{ date: defaultDate, description: "", category: "", amount_cents: 0 }}
          submitLabel="Add"
          onCancel={() => setEditing(null)}
          onSave={async (p) => (await act(() => db.addCashPurchase(p))) && (setEditing(null), true)}
        />
      )}
      {error && <p className="mt-2 text-sm text-red-600 dark:text-red-400">{error}</p>}

      {items && items.length === 0 && editing !== "new" && (
        <p className="text-sm text-faint">None in {monthLabel(month)}.</p>
      )}
      <ul className="divide-y divide-line">
        {(items ?? []).map((c) =>
          editing === c.id ? (
            <li key={c.id} className="py-3">
              <CashForm
                initial={c}
                submitLabel="Save"
                onCancel={() => setEditing(null)}
                onSave={async (p) => (await act(() => db.updateCashPurchase(c.id, p))) && (setEditing(null), true)}
              />
            </li>
          ) : (
            <li key={c.id} className="group flex items-center gap-3 py-2.5 text-sm">
              <span className="w-16 shrink-0 tabular-nums text-muted" title={c.date}>{dayLabel(c.date)}</span>
              <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: categoryColor(c.category) }} />
              <span className="min-w-0 flex-1 truncate text-ink">{c.description}</span>
              <span className="hidden text-muted sm:inline">{c.category}</span>
              <span className="w-24 text-right font-medium tabular-nums text-ink">{formatMoney(c.amount_cents)}</span>
              <button className="rounded-md p-1 text-faint hover:bg-surface-muted hover:text-ink" aria-label={`Edit ${c.description}`}
                title="Edit" onClick={() => setEditing(c.id)}>
                <Pencil size={14} />
              </button>
              <button className="rounded-md p-1 text-faint hover:bg-surface-muted hover:text-red-600" aria-label={`Delete ${c.description}`}
                title="Delete" onClick={() => confirm(`Delete “${c.description}”?`) && act(() => db.deleteCashPurchase(c.id))}>
                <Trash2 size={14} />
              </button>
            </li>
          )
        )}
      </ul>
    </Card>
  );
}

function CashForm({ initial, submitLabel, onSave, onCancel }: {
  initial: Omit<CashPurchase, "id">;
  submitLabel: string;
  onSave: (p: Omit<CashPurchase, "id">) => Promise<boolean>;
  onCancel: () => void;
}) {
  const reference = useReference();
  const [date, setDate] = useState(initial.date);
  const [description, setDescription] = useState(initial.description);
  const [category, setCategory] = useState(initial.category);
  const [amount, setAmount] = useState(dollars(initial.amount_cents || null));
  const cents = parseDollars(amount);
  const ready = date && description.trim() && category && cents;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (ready) onSave({ date, description: description.trim(), category, amount_cents: cents });
  };

  return (
    <form onSubmit={submit} className="flex flex-wrap items-center gap-2">
      <input type="date" className={`w-40 ${field}`} value={date} onChange={(e) => setDate(e.target.value)} aria-label="Date" />
      <input className={`min-w-40 flex-1 ${field}`} placeholder="What for, e.g. Farmers market" value={description}
        onChange={(e) => setDescription(e.target.value)} aria-label="Description" autoFocus />
      <select className={`w-44 ${field}`} value={category} onChange={(e) => setCategory(e.target.value)} aria-label="Category">
        <option value="">Category…</option>
        {reference?.categories.map((c) => <option key={c} value={c}>{c}</option>)}
      </select>
      <input className={`w-28 tabular-nums ${field} ${cents === undefined ? "border-red-500" : ""}`} placeholder="0.00"
        inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} aria-label="Amount" />
      <button className={buttonPrimary} disabled={!ready}>{submitLabel}</button>
      <button type="button" className={buttonGhost} onClick={onCancel}>Cancel</button>
    </form>
  );
}
