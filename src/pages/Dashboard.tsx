import { useEffect, useState } from "react";
import { Bar, BarChart, Cell, ResponsiveContainer, Tooltip, XAxis } from "recharts";
import { AlertTriangle, ChevronRight, PieChart as PieIcon } from "lucide-react";
import { Account, BudgetLine, db, Person, Spending, Statement } from "../lib/db";
import { formatMoney } from "../lib/reference";
import { monthLabel, shiftMonth, thisMonth } from "../lib/month";
import { MonthPicker } from "../components/MonthPicker";
import { CategoryBreakdown } from "../components/CategoryBreakdown";
import { Card, CardTitle, EmptyState, PageHeader, Stat } from "../components/ui";
import { coverage, coverageProblems, todayIso } from "../lib/coverage";

const HISTORY = 6; // months in the month-over-month chart

// Spending is Purchases minus Refunds, so a Category (or a month) can be negative.
const totalOf = (s: Spending) => s.categories.reduce((sum, c) => sum + c.cents, 0);
const shortMonth = (month: string) => monthLabel(month).split(" ")[0].slice(0, 3);

/** Percent change from `previous`, or null when there's nothing to compare with. */
function change(current: number, previous: number): number | null {
  return previous > 0 ? ((current - previous) / previous) * 100 : null;
}

type Destination = "budgeting" | "links" | "statements" | "shared";

export function Dashboard({ onImport, onGo }: { onImport: () => void; onGo: (page: Destination) => void }) {
  const [month, setMonth] = useState(thisMonth);
  const [history, setHistory] = useState<{ month: string; spending: Spending }[] | null>(null);
  const [budgets, setBudgets] = useState<BudgetLine[]>([]);
  const [people, setPeople] = useState<Person[]>([]);
  const [notCounted, setNotCounted] = useState(0);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [statements, setStatements] = useState<Statement[]>([]);

  useEffect(() => {
    db.getPeople().then(setPeople, () => setPeople([]));
    db.getReconcile().then((r) => setNotCounted(r.unlinked.length), () => setNotCounted(0));
    db.getAccounts().then(setAccounts, () => setAccounts([]));
    db.getStatements().then(setStatements, () => setStatements([]));
  }, []);

  useEffect(() => {
    const months = Array.from({ length: HISTORY }, (_, i) => shiftMonth(month, i - HISTORY + 1));
    Promise.all(months.map((m) => db.getSpending(m).then((spending) => ({ month: m, spending })))).then(setHistory);
    db.getBudgets(month).then(setBudgets, () => setBudgets([]));
  }, [month]);

  const current = history?.[HISTORY - 1];
  const previous = history?.[HISTORY - 2];
  const total = current ? totalOf(current.spending) : 0;
  const previousTotal = previous ? totalOf(previous.spending) : 0;
  const pct = change(total, previousTotal);
  const budgeted = budgets.filter((b) => b.budget_cents != null);
  const budgetTotal = budgeted.reduce((sum, b) => sum + (b.budget_cents ?? 0), 0);
  const budgetLeft = budgetTotal - budgeted.reduce((sum, b) => sum + b.spent_cents, 0);
  const over = budgeted
    .map((b) => ({ category: b.category, cents: b.spent_cents - (b.budget_cents ?? 0) }))
    .filter((b) => b.cents > 0)
    .sort((a, b) => b.cents - a.cents);
  const withdrawn = current?.spending.withdrawn_cents ?? 0;

  const owedToYou = people.reduce((sum, p) => sum + Math.max(0, p.balance_cents), 0);
  const youOwe = people.reduce((sum, p) => sum + Math.max(0, -p.balance_cents), 0);
  const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

  const attention: { text: string; to: Destination }[] = [
    ...over.map((b) => ({ text: `${b.category} is ${formatMoney(b.cents)} over budget`, to: "budgeting" as const })),
    ...(notCounted > 0
      ? [{ text: `${plural(notCounted, "shared expense you paid is", "shared expenses you paid are")} unlinked, so not counted yet`, to: "links" as const }]
      : []),
    ...coverageProblems(coverage(accounts, statements, todayIso())).map((text) => ({ text, to: "statements" as const })),
  ];

  return (
    <div>
      <PageHeader
        title="Dashboard"
        subtitle="Overview of your spending across every account."
        actions={<MonthPicker month={month} onChange={setMonth} latest={thisMonth()} />}
      />

      <div className={`grid grid-cols-1 sm:grid-cols-2 gap-4 mb-6 ${withdrawn > 0 ? "xl:grid-cols-4" : "lg:grid-cols-3"}`}>
        <Stat
          label="Spending"
          value={formatMoney(total)}
          caption={`For ${monthLabel(month)}${pct === null ? "" : ` · ${pct > 0 ? "+" : ""}${pct.toFixed(1)}% vs last month`}`}
        />
        {over.length > 0 ? (
          <Stat
            label="Budgets"
            value={`${over.length} over`}
            tone="bad"
            caption={`${over.map((b) => b.category).join(", ")} · ${formatMoney(budgetLeft)} left overall`}
          />
        ) : (
          <Stat
            label="Budget left"
            value={budgeted.length ? formatMoney(budgetLeft) : "—"}
            caption={budgeted.length ? `Of ${formatMoney(budgetTotal)} budgeted` : "No Budgets set for this month"}
          />
        )}
        <button onClick={() => onGo("shared")} className="text-left rounded-2xl focus-visible:outline-2 focus-visible:outline-accent">
          <Card className="h-full p-5 hover:border-field transition-colors">
            <p className="text-sm text-muted">Shared balances</p>
            {people.length === 0 ? (
              <>
                <p className="text-3xl font-bold tabular-nums mt-2 text-ink">—</p>
                <p className="text-sm text-muted mt-2">Nothing shared yet</p>
              </>
            ) : (
              <div className="mt-2 space-y-1">
                <p className="flex items-baseline justify-between gap-3">
                  <span className="text-sm text-muted">Owed to you</span>
                  <span className={`text-xl font-bold tabular-nums ${owedToYou > 0 ? "text-emerald-700 dark:text-emerald-400" : "text-ink"}`}>
                    {formatMoney(owedToYou)}
                  </span>
                </p>
                <p className="flex items-baseline justify-between gap-3">
                  <span className="text-sm text-muted">You owe</span>
                  <span className={`text-xl font-bold tabular-nums ${youOwe > 0 ? "text-red-600 dark:text-red-400" : "text-ink"}`}>
                    {formatMoney(youOwe)}
                  </span>
                </p>
              </div>
            )}
          </Card>
        </button>
        {withdrawn > 0 && (
          <Stat label="Cash withdrawn" value={formatMoney(withdrawn)} caption="ATM withdrawals, not counted as spending" />
        )}
      </div>

      {attention.length > 0 && (
        <Card className="p-6 mb-6">
          <CardTitle>Needs attention</CardTitle>
          <ul className="divide-y divide-line">
            {attention.map((item) => (
              <li key={item.text}>
                <button onClick={() => onGo(item.to)}
                  className="-mx-2 flex w-[calc(100%+1rem)] items-center gap-3 rounded-lg px-2 py-2.5 text-left text-sm text-ink hover:bg-surface-muted/60">
                  <AlertTriangle size={16} className="shrink-0 text-amber-600 dark:text-amber-400" />
                  <span className="flex-1">{item.text}</span>
                  <ChevronRight size={16} className="shrink-0 text-faint" />
                </button>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <Card className="p-6 mb-6">
        <CardTitle>Month over month</CardTitle>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-6">
          <div className="rounded-xl border border-line p-4">
            <p className="text-sm text-muted">{monthLabel(month)}</p>
            <p className="text-2xl font-bold text-ink tabular-nums mt-2">{formatMoney(total)}</p>
            <p className="text-sm text-muted mt-1">Purchases minus refunds; transfers and payments excluded</p>
          </div>
          <div className="rounded-xl border border-line p-4">
            <p className="text-sm text-muted">{monthLabel(shiftMonth(month, -1))}</p>
            <p className="text-2xl font-bold text-ink tabular-nums mt-2">{formatMoney(previousTotal)}</p>
            <p className={`text-sm mt-1 ${pct === null ? "text-muted" : pct > 0 ? "text-red-600 dark:text-red-400" : "text-emerald-700 dark:text-emerald-400"}`}>
              {pct === null ? "Nothing to compare with" : `${pct > 0 ? "Up" : "Down"} ${Math.abs(pct).toFixed(1)}% this month`}
            </p>
          </div>
        </div>
        <div className="h-44">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={(history ?? []).map((h) => ({ month: h.month, cents: Math.max(0, totalOf(h.spending)) }))}>
              <XAxis
                dataKey="month"
                tickFormatter={shortMonth}
                tickLine={false}
                axisLine={false}
                tick={{ fill: "var(--color-muted)", fontSize: 12 }}
              />
              <Tooltip
                cursor={{ fill: "var(--color-surface-muted)" }}
                formatter={(v) => [formatMoney(Number(v ?? 0)), "Spending"]}
                labelFormatter={(m) => monthLabel(String(m))}
                contentStyle={{ background: "var(--color-surface)", border: "1px solid var(--color-line)", borderRadius: 8 }}
                itemStyle={{ color: "var(--color-ink)" }}
              />
              <Bar dataKey="cents" radius={[6, 6, 0, 0]} maxBarSize={56} isAnimationActive={false}>
                {(history ?? []).map((h) => (
                  <Cell key={h.month} fill={h.month === month ? "var(--color-accent)" : "var(--color-field)"} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      </Card>

      <Card className="p-6">
        <CardTitle>Spending by category</CardTitle>
        {current && current.spending.categories.length > 0 ? (
          <CategoryBreakdown categories={current.spending.categories} />
        ) : (
          <EmptyState
            icon={<PieIcon size={36} />}
            title={`No spending in ${monthLabel(month)}`}
            hint="Import a statement that covers this month, or step back to an earlier one."
            action={
              <button onClick={onImport} className="text-sm font-medium text-ink underline underline-offset-4 hover:no-underline">
                Upload a statement
              </button>
            }
          />
        )}
      </Card>
    </div>
  );
}
