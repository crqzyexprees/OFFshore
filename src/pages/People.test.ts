import { describe, expect, it } from "vitest";
import { reminderLink } from "./People";

describe("reminderLink", () => {
  it("is an encoded mailto with the amount owed", () => {
    const link = reminderLink({ id: 1, name: "Priya", email: "priya@example.com", note: null, balance_cents: 5600 });
    expect(link.startsWith("mailto:priya%40example.com?subject=")).toBe(true);
    expect(link).not.toMatch(/\s/);
    expect(decodeURIComponent(link.split("subject=")[1].split("&")[0])).toBe("Settling up: $56.00");
    expect(decodeURIComponent(link.split("body=")[1])).toContain("you owe me $56.00");
  });
});
