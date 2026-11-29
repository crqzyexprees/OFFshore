import { describe, expect, it } from "vitest";
import { reviewOf, totals } from "./StatementReview";
import type { StatementPreview } from "../lib/db";

const line = (description: string, amount_cents: number, direction: "in" | "out", kind: "purchase" | "income") => ({
  date: "2026-11-02", description, amount_cents, direction, kind,
  category: kind === "purchase" ? "Other" : null, confidence: null, edited: false,
});

const preview: StatementPreview = {
  account_id: 1, bank: "chase", period_start: "2026-11-01", period_end: "2026-11-30",
  lines: [line("SHOES", 10000, "out", "purchase"), line("TOTAL", 99999, "out", "purchase"), line("PAYROLL", 200000, "in", "income")],
  rejected: [], replaces: null, overlaps: [], fingerprint: "abc",
};

describe("reviewing a statement", () => {
  const lines = [
    { keep: true, kind: "purchase" as const, category: "Shopping" },
    { keep: false, kind: "purchase" as const, category: "Other" },
    { keep: true, kind: "income" as const, category: null },
  ];

  it("totals only the kept lines, out and in apart", () => {
    expect(totals(preview, lines)).toEqual({ out: 10000, in: 200000 });
  });

  it("sends lines left out, and every kept line's kind and Category", () => {
    expect(reviewOf(preview, lines)).toEqual({
      fingerprint: "abc",
      skip: [1],
      changes: { "0": ["purchase", "Shopping"], "2": ["income", null] },
    });
  });
});
