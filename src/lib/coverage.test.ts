import { describe, expect, it } from "vitest";
import { Account, Statement } from "./db";
import { coverage, coverageProblems, formatRange } from "./coverage";

const card: Account = { id: 1, name: "Card", kind: "credit_card", bank: "chase", last_four: "1234" };
const bank: Account = { id: 2, name: "Checking", kind: "bank", bank: "bofa" };
let nextId = 1;
const statement = (account_id: number, period_start: string, period_end: string): Statement => ({
  id: nextId++, account_id, period_start, period_end, file_name: `${period_start}.csv`,
  imported_at: "", transactions: 1, linked_shared: 0,
});
const kinds = (c: ReturnType<typeof coverage>[number]) =>
  c.entries.map((e) => (e.kind === "statement" ? e.statement.period_start : `${e.kind} ${e.start}..${e.end}`));

describe("coverage", () => {
  it("finds a Gap between billing periods even when every month is touched", () => {
    const [c] = coverage([card], [statement(1, "2025-12-05", "2026-01-04"), statement(1, "2026-02-05", "2026-03-04")], "2026-03-10");
    expect(kinds(c)).toEqual(["2025-12-05", "gap 2026-01-05..2026-02-04", "2026-02-05"]);
  });

  it("treats back-to-back periods as complete", () => {
    const [c] = coverage([card], [statement(1, "2026-10-01", "2026-10-31"), statement(1, "2026-11-01", "2026-11-30")], "2026-12-01");
    expect(kinds(c)).toEqual(["2026-10-01", "2026-11-01"]);
  });

  it("finds an Overlap, limited to the shared days", () => {
    const [c] = coverage([bank], [statement(2, "2026-11-01", "2026-11-30"), statement(2, "2026-11-15", "2026-12-15")], "2026-12-20");
    expect(kinds(c)).toEqual(["2026-11-01", "overlap 2026-11-15..2026-11-30", "2026-11-15"]);
  });

  it("finds an Overlap with an earlier, longer Statement", () => {
    const [c] = coverage([bank], [statement(2, "2026-09-01", "2026-12-31"), statement(2, "2026-10-01", "2026-10-31"), statement(2, "2026-11-01", "2026-11-30")], "2027-01-02");
    expect(kinds(c).filter((k) => k.startsWith("overlap"))).toEqual(["overlap 2026-10-01..2026-10-31", "overlap 2026-11-01..2026-11-30"]);
  });

  it("is stale only after 35 days", () => {
    const s = [statement(1, "2026-10-01", "2026-10-31")];
    expect(coverage([card], s, "2026-12-05")[0].stale).toBe(false); // 35 days
    expect(coverage([card], s, "2026-12-06")[0].stale).toBe(true);
  });

  it("history starts at the first Statement; an Account without any says so", () => {
    const problems = coverageProblems(coverage([card, bank], [statement(1, "2026-11-01", "2026-11-30")], "2026-12-01"));
    expect(problems).toEqual(["Checking has no statements yet"]);
  });
});

describe("formatRange", () => {
  it("shows the year once when both ends share it", () => {
    expect(formatRange("2026-01-05", "2026-02-04")).toMatch(/^Jan 5 – Feb 4, 2026$/);
    expect(formatRange("2025-12-05", "2026-01-04")).toMatch(/2025.*2026/);
  });
});
