import { useEffect, useState } from "react";
import { BudgetLine, db } from "../lib/db";
import { categoryColor } from "../lib/categories";
import { formatMoney, useReference } from "../lib/reference";
import { monthLabel, thisMonth } from "../lib/month";
import { dollars, parseDollars } from "../lib/money";
import { MonthPicker } from "../components/MonthPicker";
import { Card, CardTitle, PageHeader, Stat, buttonGhost, field } from "../components/ui";

export function Budgets() {
  const reference = useReference();
  const [month, setMonth] = useState(thisMonth);
  const [lines, setLines] = useState<BudgetLine[] | null>(null);
  const [extra, setExtra] = useState<string[]>([]); // Categories added to the table but not yet budgeted
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);

  const load = () =>
    db.getBudgets(month).then(setLines, (e) => setError(e instanceof Error ? e.message : String(e)));

  useEffect(() => {
    setLines(null);
    setExtra([]);
    load();
  }, [month]);

  const save = async (category: string, cents: number | null) => {
    setError(null);
    try {
      await db.setBudget(month, category, cents);
      await load();
      setSaved(category);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  const rows: BudgetLine[] = [
    ...(lines ?? []),
    ...extra.filter((c) => !lines?.some((l) => l.category === c)).map((category) => ({ category, budget_cents: null, spent_cents: 0 })),
  ];
  const budgeted = rows.filter((l) => l.budget_cents != null);
  const planned = budgeted.reduce((sum, l) => sum + (l.budget_cents ?? 0), 0);
  const spentInBudgets = budgeted.reduce((sum, l) => sum + l.spent_cents, 0);
  const overCount = budgeted.filter((l) => l.spent_cents > (l.budget_cents ?? 0)).length;
  const unplanned = rows.filter((l) => l.budget_cents == null).reduce((sum, l) => sum + Math.max(0, l.spent_cents), 0);
  // The table holds Budgets, and Categories the user is giving one; the rest
  // of the month's spending is listed below it, each a click from a Budget.
  const inTable = rows.filter((l) => l.budget_cents != null || extra.includes(l.category));
  const unbudgeted = rows
    .filter((l) => !inTable.includes(l) && l.spent_cents !== 0)
    .sort((a, b) => b.spent_cents - a.spent_cents);
  const addable = (reference?.categories ?? []).filter((c) => !inTable.some((l) => l.category === c) && !unbudgeted.some((l) => l.category === c));
  const giveBudget = (category: string) => setExtra((x) => [...x, category]);

  return (
    <div>
      <PageHeader
        title="Budgeting"
        subtitle="A monthly Budget per category, compared with your spending. A Budget carries forward until you change it."
        actions={<MonthPicker month={month} onChange={setMonth} />}
      />

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-6">
        <Stat label="Budgeted" value={formatMoney(planned)} caption={`Across ${budgeted.length} ${budgeted.length === 1 ? "category" : "categories"}`} />
        {/* A total left can hide a Budget that's over, so say so first. */}
        {overCount > 0 ? (
          <Stat
            label="Remaining"
            value={`${overCount} over`}
            tone="bad"
            caption={`${formatMoney(planned - spentInBudgets)} left overall · ${formatMoney(spentInBudgets)} spent`}
          />
        ) : (
          <Stat
            label="Remaining"
            value={formatMoney(planned - spentInBudgets)}
            caption={`${formatMoney(spentInBudgets)} spent in budgeted categories`}
          />
        )}
        <Stat label="Spending without a Budget" value={formatMoney(unplanned)} caption="In categories with no Budget" />
      </div>

      <Card className="p-6">
        <CardTitle
          actions={
            <select
              value=""
              onChange={(e) => e.target.value && giveBudget(e.target.value)}
              className={field}
              aria-label="Add a category"
            >
              <option value="">Add a category…</option>
              {addable.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          }
        >
          Budgets this month
        </CardTitle>

        {error && <p className="mb-3 text-sm text-red-600 dark:text-red-400">{error}</p>}

        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-muted bg-surface-muted">
                <th className="py-3 px-4 font-medium rounded-l-lg">Category</th>
                <th className="py-3 px-4 font-medium">Budget</th>
                <th className="py-3 px-4 font-medium">Spent</th>
                <th className="py-3 px-4 font-medium rounded-r-lg">Remaining</th>
              </tr>
            </thead>
            <tbody>
              {lines === null ? (
                <tr><td colSpan={4} className="py-6 px-4 text-muted">Loading…</td></tr>
              ) : inTable.length === 0 ? (
                <tr><td colSpan={4} className="py-6 px-4 text-muted">No Budgets in {monthLabel(month)} yet. Set one below, or add a category.</td></tr>
              ) : (
                inTable.map((line) => (
                  <BudgetRow key={line.category} line={line} saved={saved === line.category} onSave={save}
                    autoFocus={line.budget_cents == null && extra[extra.length - 1] === line.category} />
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="mt-4 border-t border-line pt-4 text-sm text-muted">
          Total budgeted: <span className="font-semibold text-ink tabular-nums">{formatMoney(planned)}</span>
          <span className="ml-3 text-xs text-faint">Changes save as you go. Empty a Budget to remove it from this month on.</span>
        </div>
      </Card>

      {unbudgeted.length > 0 && (
        <Card className="p-6 mt-6">
          <CardTitle>Spending without a Budget</CardTitle>
          <ul className="divide-y divide-line">
            {unbudgeted.map((line) => (
              <li key={line.category} className="flex items-center gap-3 py-2.5 text-sm">
                <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: categoryColor(line.category) }} />
                <span className="flex-1 text-ink">{line.category}</span>
                <span className={`tabular-nums ${line.spent_cents < 0 ? "text-emerald-700 dark:text-emerald-400" : "text-ink-soft"}`}>
                  {formatMoney(line.spent_cents)}
                </span>
                <button className={buttonGhost} onClick={() => giveBudget(line.category)}>Set Budget</button>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}

/** From this share of a Budget spent, the bar warns that it's nearly used up. */
const NEAR = 0.9;
const BUDGET_BAR = { fine: "bg-muted", near: "bg-amber-500", over: "bg-red-600 dark:bg-red-500" };
const BUDGET_TEXT = {
  fine: "text-ink-soft",
  near: "text-amber-700 dark:text-amber-400",
  over: "text-red-600 dark:text-red-400",
};

function BudgetRow({ line, saved, onSave, autoFocus }: {
  line: BudgetLine;
  saved: boolean;
  autoFocus?: boolean;
  onSave: (category: string, cents: number | null) => void;
}) {
  const remaining = line.budget_cents == null ? null : line.budget_cents - line.spent_cents;
  const share = line.budget_cents ? Math.max(0, line.spent_cents) / line.budget_cents : 0;
  // How the bar reads: fine, close to the Budget (90%+), or over it.
  const state = share > 1 ? "over" : share >= NEAR ? "near" : "fine";
  return (
    <tr className="border-b border-line-soft last:border-0">
      <td className="py-3 px-4">
        <span className="inline-flex items-center gap-2.5 font-medium text-ink">
          <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: categoryColor(line.category) }} />
          {line.category}
        </span>
      </td>
      <td className="py-3 px-4">
        <AmountInput key={line.budget_cents} initial={line.budget_cents} saved={saved} autoFocus={autoFocus}
          onCommit={(c) => onSave(line.category, c)} />
      </td>
      <td className="py-3 px-4 tabular-nums text-ink-soft">{formatMoney(line.spent_cents)}</td>
      <td className="py-3 px-4 min-w-40">
        {remaining == null ? (
          <span className="text-faint">Enter an amount</span>
        ) : (
          <>
            <span className={`tabular-nums ${BUDGET_TEXT[state]}`}>
              {remaining < 0 ? `${formatMoney(-remaining)} over` : `${formatMoney(remaining)} left`}
            </span>
            <div className="mt-1.5 h-1.5 rounded-full bg-surface-muted overflow-hidden">
              <div className={`h-full rounded-full ${BUDGET_BAR[state]}`} style={{ width: `${Math.min(share, 1) * 100}%` }} />
            </div>
          </>
        )}
      </td>
    </tr>
  );
}

/** A dollar amount saved on Enter or when it loses focus. */
function AmountInput({ initial, saved, onCommit, autoFocus }: {
  initial: number | null;
  saved: boolean;
  autoFocus?: boolean;
  onCommit: (cents: number | null) => void;
}) {
  const [text, setText] = useState(dollars(initial));
  const parsed = parseDollars(text);
  const commit = () => {
    if (parsed !== undefined && parsed !== initial) onCommit(parsed);
  };
  return (
    <span className="inline-flex items-center gap-2">
      <input
        value={text}
        autoFocus={autoFocus}
        inputMode="decimal"
        aria-label="Budget"
        aria-invalid={parsed === undefined}
        placeholder="0"
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
        className={`w-28 tabular-nums ${field} ${parsed === undefined ? "border-red-500" : ""}`}
      />
      {saved && <span className="text-xs text-faint">Saved</span>}
    </span>
  );
}
