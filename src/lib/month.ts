/** Calendar months as "YYYY-MM", the form the backend uses. */

export const monthKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;

export const thisMonth = () => monthKey(new Date());

export const shiftMonth = (month: string, by: number) => {
  const [y, m] = month.split("-").map(Number);
  return monthKey(new Date(y, m - 1 + by, 1));
};

export const monthLabel = (month: string) => {
  const [y, m] = month.split("-").map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString(undefined, { month: "long", year: "numeric" });
};

/** "Nov 13", or "Nov 13, 2025" when it isn't this year. */
export const dayLabel = (iso: string) =>
  new Date(`${iso}T00:00:00`).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    ...(iso.slice(0, 4) !== String(new Date().getFullYear()) && { year: "numeric" }),
  });
