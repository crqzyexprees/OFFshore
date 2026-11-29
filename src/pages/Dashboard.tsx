import { useEffect, useState } from "react";
import { Bar, BarChart, Cell, LabelList, ResponsiveContainer, Tooltip, XAxis } from "recharts";
import { AlertTriangle, ChevronRight, FileCheck2, FileDown, PieChart as PieIcon, X } from "lucide-react";
import { Account, BudgetLine, db, Person, Spending, Statement } from "../lib/db";
import { formatMoney } from "../lib/reference";
import { monthLabel, shiftMonth, thisMonth } from "../lib/month";
import { MonthPicker } from "../components/MonthPicker";
import { CategoryBreakdown } from "../components/CategoryBreakdown";
import { Card, CardTitle, EmptyState, PageHeader, Stat, buttonGhost } from "../components/ui";
import { shell } from "../lib/backend";
import { coverage, coverageProblems, todayIso } from "../lib/coverage";

const HISTORY = 6; // months in the month-over-month chart

// Spending is Purchases minus Refunds, so a Category (or a month) can be negative.
const totalOf = (s: Spending) => s.categories.reduce((sum, c) => sum + c.cents, 0);
const shortMonth = (month: string) => monthLabel(month).split(" ")[0].slice(0, 3);

/** Percent change from `previous`, or null when there's nothing to compare with. */
function change(current: number, previous: number): number | null {
  return previous > 0 ? ((current - previous) / previous) * 100 : null;
}

/** A bar's amount, short enough to sit above it: "$519", "$1.6k". Empty months get none. */
const barLabel = (value: unknown) => {
  const dollars = Number(value) / 100;
  if (!dollars) return "";
  return dollars >= 1000 ? `$${(dollars / 1000).toFixed(1)}k` : `$${Math.round(dollars)}`;
};

type Saved = { path: string } | { error: string } | null;

/** Saves the shown month's Monthly report as a PDF or a CSV. */
function ReportButtons({ month, onSaved }: { month: string; onSaved: (s: Saved) => void }) {
  const [busy, setBusy] = useState<"pdf" | "csv" | null>(null);
  const save = async (kind: "pdf" | "csv") => {
    setBusy(kind);
    try {
      onSaved(await db.saveReport(month, kind));
    } catch (e) {
      onSaved({ error: e instanceof Error ? e.message : String(e) });
    } finally {
      setBusy(null);
    }
  };
  return (
    <>
      {(["pdf", "csv"] as const).map((kind) => (
        <button key={kind} className={buttonGhost} disabled={busy !== null} onClick={() => save(kind)}
          title={`Save ${monthLabel(month)} as a ${kind.toUpperCase()} report`}>
          <FileDown size={15} /> {busy === kind ? "Saving…" : `${kind.toUpperCase()} report`}
        </button>
      ))}
    </>
  );
}

type Destination = "budgeting" | "links" | "statements" | "shared";

export function Dashboard({ onImport, onGo }: { onImport: () => void; onGo: (page: Destination) => void }) {
  const [month, setMonth] = useState(thisMonth);
  const [history, setHistory] = useState<{ month: string; spending: Spending }[] | null>(null);
  const [budgets, setBudgets] = useState<BudgetLine[]>([]);
  const [people, setPeople] = useState<Person[]>([]);
  const [saved, setSaved] = useState<Saved>(null);
  const [notCounted, setNotCounted] = useState(0);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [statements, setStatements] = useState<Statement[]>([]);

  useEffect(() => {
    db.getPeople().then(setPeople, () => setPeople([]));
    db.getLinks().then((r) => setNotCounted(r.unlinked.length), () => setNotCounted(0));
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
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <ReportButtons month={month} onSaved={setSaved} />
            <MonthPicker month={month} onChange={setMonth} latest={thisMonth()} />
          </div>
        }
      />

      {saved && (
        <div className="mb-6 flex flex-wrap items-center gap-3 rounded-xl border border-line bg-surface px-4 py-3 text-sm">
          {"error" in saved ? (
            <span className="flex-1 text-red-600 dark:text-red-400">{saved.error}</span>
          ) : (
            <>
              <FileCheck2 size={16} className="shrink-0 text-emerald-700 dark:text-emerald-400" />
              <span className="min-w-0 flex-1 break-all text-ink-soft">Saved {saved.path}</span>
              <button className={buttonGhost} onClick={() => shell.openOutside(saved.path).catch((e) => setSaved({ error: String(e) }))}>
                Open
              </button>
            </>
          )}
          <button className="rounded-md p-1 text-faint hover:text-ink" onClick={() => setSaved(null)} aria-label="Dismiss">
            <X size={15} />
          </button>
        </div>
      )}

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
        <p className="mb-4 -mt-2 text-sm text-muted">
          {pct === null ? (
            "Nothing earlier to compare with."
          ) : (
            <>
              <span className={pct > 0 ? "text-red-600 dark:text-red-400" : "text-emerald-700 dark:text-emerald-400"}>
                {pct > 0 ? "Up" : "Down"} {Math.abs(pct).toFixed(1)}%
              </span>{" "}
              from {monthLabel(shiftMonth(month, -1))} ({formatMoney(previousTotal)}).
            </>
          )}
        </p>
        <div className="h-44">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={(history ?? []).map((h) => ({ month: h.month, cents: Math.max(0, totalOf(h.spending)) }))} margin={{ top: 22 }}>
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
                <LabelList dataKey="cents" position="top" formatter={barLabel} fill="var(--color-muted)" fontSize={12} />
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
