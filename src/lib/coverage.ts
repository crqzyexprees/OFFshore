import { Account, Statement } from "./db";

/** How long after its latest Statement ends an Account counts as stale:
 * one billing cycle, plus a few days for the next Statement to arrive. */
export const STALE_AFTER_DAYS = 35;

const DAY = 24 * 60 * 60 * 1000;
const toTime = (iso: string) => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10));
const fromTime = (t: number) => new Date(t).toISOString().slice(0, 10);
const addDays = (iso: string, days: number) => fromTime(toTime(iso) + days * DAY);

export const todayIso = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

const short = (iso: string, withYear: boolean) =>
  new Date(`${iso}T00:00:00`).toLocaleDateString(undefined, { month: "short", day: "numeric", ...(withYear && { year: "numeric" }) });

/** "Jan 5 – Feb 4, 2026", or with both years when they differ. */
export const formatRange = (start: string, end: string) =>
  start.slice(0, 4) === end.slice(0, 4) ? `${short(start, false)} – ${short(end, true)}` : `${short(start, true)} – ${short(end, true)}`;

/** One row of an Account's history: a Statement, or the Gap or Overlap before it. */
export type Entry =
  | { kind: "statement"; statement: Statement }
  | { kind: "gap"; start: string; end: string }
  | { kind: "overlap"; start: string; end: string; between: [Statement, Statement] };

export interface Coverage {
  account: Account;
  /** Oldest first. History starts at the first Statement, so nothing before it is a Gap. */
  entries: Entry[];
  latestEnd: string | null;
  /** The latest Statement ended more than STALE_AFTER_DAYS ago. */
  stale: boolean;
}

/** Each Account's Statements in order, with the Gaps and Overlaps between them (see GLOSSARY.md). */
export function coverage(accounts: Account[], statements: Statement[], today: string): Coverage[] {
  return accounts.map((account) => {
    const own = statements
      .filter((s) => s.account_id === account.id)
      .sort((a, b) => a.period_start.localeCompare(b.period_start) || a.period_end.localeCompare(b.period_end));
    const entries: Entry[] = [];
    let reach: Statement | null = null; // the Statement that covers the latest day so far
    for (const s of own) {
      if (reach && s.period_start > addDays(reach.period_end, 1)) {
        entries.push({ kind: "gap", start: addDays(reach.period_end, 1), end: addDays(s.period_start, -1) });
      } else if (reach && s.period_start <= reach.period_end) {
        const end = s.period_end < reach.period_end ? s.period_end : reach.period_end;
        entries.push({ kind: "overlap", start: s.period_start, end, between: [reach, s] });
      }
      entries.push({ kind: "statement", statement: s });
      if (!reach || s.period_end > reach.period_end) reach = s;
    }
    const latestEnd = reach?.period_end ?? null;
    const stale = latestEnd !== null && (toTime(today) - toTime(latestEnd)) / DAY > STALE_AFTER_DAYS;
    return { account, entries, latestEnd, stale };
  });
}

/** One line per problem, for the Dashboard's Needs attention. */
export function coverageProblems(accounts: Coverage[]): string[] {
  return accounts.flatMap(({ account, entries, latestEnd, stale }) => {
    if (latestEnd === null) return [`${account.name} has no statements yet`];
    const problems: string[] = entries.flatMap((e) =>
      e.kind === "gap"
        ? [`${account.name}: no statement for ${formatRange(e.start, e.end)}`]
        : e.kind === "overlap"
          ? [`${account.name}: two statements both cover ${formatRange(e.start, e.end)}`]
          : []
    );
    if (stale) problems.push(`${account.name}: nothing since ${short(latestEnd, true)}`);
    return problems;
  });
}
