import { useState } from "react";
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from "recharts";
import { categoryColor } from "../lib/categories";
import { formatMoney } from "../lib/reference";

const SHOWN = 6; // Categories listed before "Show all"

/** Spending per Category as a donut and a ranked list with a bar each.
 * Negative Categories (more Refunds than Purchases) are listed but left out
 * of the donut. With `onSelect`, a row picks that Category (`selected`). */
export function CategoryBreakdown({ categories, onSelect, selected }: {
  categories: { category: string; cents: number }[];
  onSelect?: (category: string) => void;
  selected?: string;
}) {
  const [showAll, setShowAll] = useState(false);
  const ranked = [...categories].sort((a, b) => b.cents - a.cents);
  const total = ranked.reduce((sum, c) => sum + c.cents, 0);
  const largest = Math.max(1, ...ranked.map((c) => c.cents));
  const slices = ranked.filter((c) => c.cents > 0).map((c) => ({ name: c.category, value: c.cents }));
  const hidden = ranked.length - SHOWN;
  const listed = showAll || hidden <= 1 ? ranked : ranked.slice(0, SHOWN);

  return (
    <div className="grid grid-cols-1 md:grid-cols-[220px_1fr] gap-6 md:gap-10 items-center">
      <div className="relative h-[200px]">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie
              data={slices}
              innerRadius={56}
              outerRadius={92}
              dataKey="value"
              stroke="var(--color-surface)"
              strokeWidth={slices.length > 1 ? 2 : 0}
              startAngle={90}
              endAngle={-270}
              isAnimationActive={false}
            >
              {slices.map(({ name }) => (
                <Cell key={name} fill={categoryColor(name)} />
              ))}
            </Pie>
            <Tooltip
              formatter={(v) => formatMoney(Number(v ?? 0))}
              contentStyle={{ background: "var(--color-surface)", border: "1px solid var(--color-line)", borderRadius: 8 }}
              itemStyle={{ color: "var(--color-ink)" }}
            />
          </PieChart>
        </ResponsiveContainer>
        <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
          <span className="text-xs text-muted">Total</span>
          <span className="text-sm font-semibold text-ink tabular-nums">{formatMoney(total)}</span>
        </div>
      </div>

      <div>
        <ul className="divide-y divide-line">
          {listed.map(({ category, cents }) => {
            const row = (
              <>
                <span className="flex min-w-0 flex-1 items-center gap-2.5">
                  <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: categoryColor(category) }} />
                  <span className="truncate text-sm text-ink">{category}</span>
                </span>
                <span className="hidden h-1.5 w-1/3 overflow-hidden rounded-full bg-surface-muted sm:block">
                  {cents > 0 && (
                    <span className="block h-full rounded-full"
                      style={{ width: `${(cents / largest) * 100}%`, backgroundColor: categoryColor(category) }} />
                  )}
                </span>
                <span className="w-9 text-right text-xs text-faint tabular-nums">
                  {total > 0 && cents > 0 ? `${Math.round((cents / total) * 100)}%` : ""}
                </span>
                <span className={`w-24 text-right text-sm font-semibold tabular-nums ${cents < 0 ? "text-emerald-700 dark:text-emerald-400" : "text-ink"}`}>
                  {formatMoney(cents)}
                </span>
              </>
            );
            return (
              <li key={category}>
                {onSelect ? (
                  <button
                    onClick={() => onSelect(category)}
                    aria-pressed={selected === category}
                    title={selected === category ? "Show every category" : `Show only ${category}`}
                    className={`-mx-2 flex w-[calc(100%+1rem)] items-center gap-3 rounded-lg px-2 py-2 text-left hover:bg-surface-muted/60 ${
                      selected === category ? "bg-surface-muted" : ""
                    }`}
                  >
                    {row}
                  </button>
                ) : (
                  <div className="flex items-center gap-3 py-2">{row}</div>
                )}
              </li>
            );
          })}
        </ul>
        {hidden > 1 && (
          <button onClick={() => setShowAll((v) => !v)} className="mt-2 text-sm font-medium text-muted hover:text-ink">
            {showAll ? "Show fewer" : `Show all ${ranked.length} categories`}
          </button>
        )}
      </div>
    </div>
  );
}
