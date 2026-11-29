import { connectBackend } from "./backend";

/** A failed request. `problem` is set when an import can't go ahead as asked. */
export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly problem?: ImportProblem
  ) {
    super(message);
  }
}

type Rejected = { line: string; reason: string }[];

/**
 * Why a Statement couldn't be imported. Mirrors the ImportProblem classes in
 * backend/statement_import/__init__.py (tests/test_api.py checks they match).
 */
export type ImportProblem = { message: string } & (
  | { problem: "import_failed" }
  | { problem: "needs_account"; bank: string | null; last_four: string | null }
  | { problem: "needs_period"; account_id: number }
  | { problem: "account_mismatch"; bank: string | null; last_four: string | null }
  | { problem: "no_transactions"; rejected: Rejected }
);

/** Sent when the backend answers that SplitLens is locked. */
export const LOCKED_EVENT = "splitlens:locked";

export interface LockStatus {
  set: boolean;
  locked: boolean;
  min_password: number;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const { url, token } = await connectBackend();
  // FormData bodies must let the browser set their own multipart Content-Type.
  const jsonHeaders: Record<string, string> =
    init?.body instanceof FormData ? {} : { "Content-Type": "application/json" };
  if (token) jsonHeaders.Authorization = `Bearer ${token}`;
  const res = await fetch(`${url}${path}`, {
    ...init,
    headers: { ...jsonHeaders, ...init?.headers },
  });
  if (res.status === 423) window.dispatchEvent(new Event(LOCKED_EVENT));
  if (!res.ok) {
    const detail = (await res.json().catch(() => ({}))).detail;
    if (detail && typeof detail === "object" && !Array.isArray(detail)) {
      throw new ApiError(detail.message ?? `Request failed: ${res.status}`, res.status, detail as ImportProblem);
    }
    const message =
      typeof detail === "string"
        ? detail
        : Array.isArray(detail)
          ? detail.map((e: { msg: string }) => e.msg).join("; ")
          : `Request failed: ${res.status}`;
    throw new ApiError(message, res.status);
  }
  if (res.status === 204) return undefined as T;
  return res.json();
}

/** Kinds come from the backend's vocabulary (see Reference), not from here. */
export type AccountKind = string;
export type Kind = string;

export interface Account {
  id?: number;
  name: string;
  kind: AccountKind;
  bank: string;
  last_four?: string;
  color?: string;
}

export interface Transaction {
  id: number;
  account_id: number;
  statement_id: number;
  date: string;
  description: string;
  amount_cents: number;
  direction: "in" | "out";
  kind: Kind;
  /** Only categorized kinds (Reference.categorized_kinds) have a Category. */
  category: string | null;
  category_confidence: number | null;
  overridden: boolean;
  override_kind: Kind | null;
  override_category: string | null;
  /** The Shared Expense this Purchase pays for, if any. */
  shared_expense_id: number | null;
}

type Named = { id: string; name: string };

/** The domain's vocabularies, as the backend defines them (backend/vocabulary.py). */
export interface Reference {
  banks: Named[];
  kinds: Named[];
  categorized_kinds: Kind[];
  account_kinds: Named[];
  categories: string[];
}

/** A Category's Budget (null: none) beside what was spent, for one month. */
export interface BudgetLine {
  category: string;
  budget_cents: number | null;
  spent_cents: number;
}

export interface Statement {
  id: number;
  account_id: number;
  period_start: string;
  period_end: string;
  file_name: string | null;
  imported_at: string;
  transactions: number;
  /** How many of its Transactions pay for a Shared Expense. */
  linked_shared: number;
}

/** Spending on no Statement, entered by hand (GLOSSARY.md). */
export interface CashPurchase {
  id: number;
  date: string;
  description: string;
  category: string;
  amount_cents: number;
}

/** What the user enters about a Person. */
export interface PersonDetails {
  name: string;
  note: string | null;
  email: string | null;
}

export interface Person {
  id: number;
  name: string;
  note: string | null;
  email: string | null;
  /** Positive: they owe you. Negative: you owe them. */
  balance_cents: number;
}

export interface Group {
  id: number;
  name: string;
  members: { id: number; name: string }[];
}

export interface SharedExpense {
  id: number;
  date: string;
  description: string;
  category: string;
  total_cents: number;
  your_share_cents: number;
  /** null: you paid. */
  paid_by: number | null;
  paid_by_name: string | null;
  group_id: number | null;
  group_name: string | null;
  standalone: boolean;
  from_splitwise: boolean;
  shares: { person_id: number; name: string; cents: number }[];
  transaction: { id: number; date: string; description: string; amount_cents: number } | null;
  /** Whether your Share counts as Spending yet. */
  counted: boolean;
}

export interface NewSharedExpense {
  date: string;
  description: string;
  category: string;
  total_cents: number;
  your_share_cents: number;
  paid_by: number | null;
  shares: { person_id: number; cents: number }[];
  group_id?: number | null;
  transaction_id?: number | null;
  standalone?: boolean;
}

export interface Settlement {
  id: number;
  date: string;
  person_id: number;
  name: string;
  cents: number;
  direction: "to_them" | "from_them";
  note: string | null;
}

export interface LinkSuggestion {
  expense_id: number;
  transaction_id: number;
  score: number;
  reason: string;
  expense: { id: number; date: string; description: string; total_cents: number };
  transaction: { id: number; date: string; description: string; amount_cents: number };
}

export interface SplitwisePreview {
  members: string[];
  rows: number;
  payments: number;
  first_date: string | null;
  last_date: string | null;
  rejected: Rejected;
}

export interface SplitwiseResult {
  imported: number;
  settlements: number;
  already_imported: number;
  not_involving_you: number;
  skipped: Rejected;
}

export interface Spending {
  categories: { category: string; cents: number }[];
  withdrawn_cents: number;
}

export interface ImportResult {
  statement_id: number;
  account_id: number;
  bank: string | null;
  period_start: string;
  period_end: string;
  imported: number;
  replaced: boolean;
  rejected: Rejected;
  unmatched_overrides: {
    date: string;
    description: string;
    amount_cents: number;
    direction: "in" | "out";
    override_kind: Kind | null;
    override_category: string | null;
  }[];
  /** Shared Expenses whose Purchase isn't in the new import: now Unlinked again. */
  unmatched_links: {
    expense_id: number;
    expense_description: string;
    date: string;
    description: string;
    amount_cents: number;
  }[];
  /** The Account's other Statements this one shares days with (an Overlap). */
  overlaps: {
    statement_id: number;
    file_name: string | null;
    period_start: string;
    period_end: string;
    overlap_start: string;
    overlap_end: string;
  }[];
}

/** A Statement read but not stored yet, for the user to check first. */
export interface StatementPreview {
  account_id: number;
  bank: string | null;
  period_start: string;
  period_end: string;
  lines: {
    date: string;
    description: string;
    amount_cents: number;
    direction: "in" | "out";
    kind: Kind;
    category: string | null;
    confidence: number | null;
    /** The kind or Category comes from an earlier edit of this line. */
    edited: boolean;
  }[];
  rejected: Rejected;
  /** The saved Statement with this period, which saving replaces. */
  replaces: { id: number; file_name: string | null; imported_at: string } | null;
  overlaps: ImportResult["overlaps"];
  fingerprint: string;
}

/** What the user decided while reviewing: lines (by position) left out, and each kept line's kind and Category. */
export interface StatementReview {
  fingerprint: string;
  skip: number[];
  changes: Record<string, [Kind, string | null]>;
}

export interface ImportOptions {
  accountId?: number;
  period?: { start: string; end: string };
}

function importForm(file: File, options: ImportOptions) {
  const form = new FormData();
  form.append("file", file);
  if (options.accountId != null) form.append("account_id", String(options.accountId));
  if (options.period) {
    form.append("period_start", options.period.start);
    form.append("period_end", options.period.end);
  }
  return form;
}

export const db = {
  getReference: () => request<Reference>("/api/reference"),

  getAccounts: () => request<Account[]>("/api/accounts"),

  addAccount: async (account: Account) => {
    const res = await request<{ id: number }>("/api/accounts", {
      method: "POST",
      body: JSON.stringify(account),
    });
    return res.id;
  },

  deleteAccount: (id: number) =>
    request<void>(`/api/accounts/${id}`, { method: "DELETE" }),

  getTransactions: (filter: { accountId?: number; month?: string; category?: string; kind?: Kind } = {}) => {
    const params = new URLSearchParams();
    if (filter.accountId != null) params.set("account_id", String(filter.accountId));
    if (filter.month) params.set("month", filter.month);
    if (filter.category) params.set("category", filter.category);
    if (filter.kind) params.set("kind", filter.kind);
    const qs = params.toString();
    return request<Transaction[]>(`/api/transactions${qs ? `?${qs}` : ""}`);
  },

  getStatements: () => request<Statement[]>("/api/statements"),

  /** Removes the Statement with its Transactions and any edits made to them. */
  /** `unlinked_shared`: Shared Expenses its Purchases paid for, now Unlinked again. */
  deleteStatement: (id: number) =>
    request<{ ok: true; unlinked_shared: { id: number; date: string; description: string }[] }>(`/api/statements/${id}`, { method: "DELETE" }),

  getSpending: (month: string) => request<Spending>(`/api/spending/${month}`),
  getCashPurchases: (month: string) => request<CashPurchase[]>(`/api/cash?month=${month}`),
  addCashPurchase: (p: Omit<CashPurchase, "id">) =>
    request<{ id: number }>("/api/cash", { method: "POST", body: JSON.stringify(p) }),
  updateCashPurchase: (id: number, p: Omit<CashPurchase, "id">) =>
    request<{ ok: true }>(`/api/cash/${id}`, { method: "PUT", body: JSON.stringify(p) }),
  deleteCashPurchase: (id: number) => request<{ ok: true }>(`/api/cash/${id}`, { method: "DELETE" }),

  getPeople: () => request<Person[]>("/api/people"),
  addPerson: (person: PersonDetails) =>
    request<{ id: number }>("/api/people", { method: "POST", body: JSON.stringify(person) }),
  updatePerson: (id: number, person: PersonDetails) =>
    request<{ ok: true }>(`/api/people/${id}`, { method: "PUT", body: JSON.stringify(person) }),
  deletePerson: (id: number) => request<{ ok: true }>(`/api/people/${id}`, { method: "DELETE" }),
  /** Records the Settlement that brings this Person's Balance to zero. */
  settleUp: (id: number, date: string) =>
    request<{ settlement_id: number | null }>(`/api/people/${id}/settle`, { method: "POST", body: JSON.stringify({ date }) }),

  getGroups: () => request<Group[]>("/api/groups"),
  addGroup: (name: string, memberIds: number[] = []) =>
    request<{ id: number }>("/api/groups", { method: "POST", body: JSON.stringify({ name, member_ids: memberIds }) }),
  addMember: (groupId: number, personId: number) =>
    request<{ ok: true }>(`/api/groups/${groupId}/members`, { method: "POST", body: JSON.stringify({ person_id: personId }) }),
  removeMember: (groupId: number, personId: number) =>
    request<{ ok: true }>(`/api/groups/${groupId}/members/${personId}`, { method: "DELETE" }),
  deleteGroup: (id: number) => request<{ ok: true }>(`/api/groups/${id}`, { method: "DELETE" }),

  getShared: (month?: string) => request<SharedExpense[]>(`/api/shared${month ? `?month=${month}` : ""}`),
  addShared: (expense: NewSharedExpense) =>
    request<{ id: number }>("/api/shared", { method: "POST", body: JSON.stringify(expense) }),
  updateShared: (id: number, expense: NewSharedExpense) =>
    request<{ ok: true }>(`/api/shared/${id}`, { method: "PUT", body: JSON.stringify(expense) }),
  deleteShared: (id: number) => request<{ ok: true }>(`/api/shared/${id}`, { method: "DELETE" }),
  /** Links the expense to the Purchase that paid for it; null unlinks. */
  linkShared: (id: number, transactionId: number | null) =>
    request<{ ok: true }>(`/api/shared/${id}/link`, { method: "POST", body: JSON.stringify({ transaction_id: transactionId }) }),
  /** Marks an expense you paid as paid outside your tracked accounts, so your Share counts. */
  setStandalone: (id: number, standalone: boolean) =>
    request<{ ok: true }>(`/api/shared/${id}/standalone`, { method: "POST", body: JSON.stringify({ standalone }) }),

  getSettlements: () => request<Settlement[]>("/api/settlements"),
  /** A payment between you and one Person, for any amount: it moves their Balance, never Spending. */
  addSettlement: (settlement: Omit<Settlement, "id" | "name">) =>
    request<{ id: number }>("/api/settlements", { method: "POST", body: JSON.stringify(settlement) }),
  deleteSettlement: (id: number) => request<{ ok: true }>(`/api/settlements/${id}`, { method: "DELETE" }),

  getLinks: () => request<{ suggestions: LinkSuggestion[]; unlinked: SharedExpense[] }>("/api/links"),

  previewSplitwise: (file: File) => {
    const form = new FormData();
    form.append("file", file);
    return request<SplitwisePreview>("/api/splitwise/preview", { method: "POST", body: form });
  },
  importSplitwise: (file: File, yourName: string, groupName: string) => {
    const form = new FormData();
    form.append("file", file);
    form.append("your_name", yourName);
    if (groupName.trim()) form.append("group_name", groupName.trim());
    return request<SplitwiseResult>("/api/splitwise/import", { method: "POST", body: form });
  },

  getBudgets: (month: string) =>
    request<{ categories: BudgetLine[] }>(`/api/budgets/${month}`).then((r) => r.categories),

  /** Sets a Category's Budget from `month` on; null removes it from then. */
  setBudget: (month: string, category: string, amountCents: number | null) =>
    request<{ ok: true }>(`/api/budgets/${month}`, {
      method: "PUT",
      body: JSON.stringify({ category, amount_cents: amountCents }),
    }),

  /**
   * Sets both parts of a Transaction's Override; null clears that part.
   * `repredicted` is how many other Transactions' Categories changed as a result.
   */
  setOverride: (txId: number, override: { kind: Kind | null; category: string | null }) =>
    request<{ repredicted: number }>(`/api/transactions/${txId}/override`, {
      method: "POST",
      body: JSON.stringify(override),
    }),

  /** Reads a Statement without storing it. */
  previewStatement: (file: File, options: ImportOptions = {}) =>
    request<StatementPreview>("/api/import/preview", { method: "POST", body: importForm(file, options) }),

  /** Stores a Statement; with `review`, as the user reviewed it. */
  importStatement: (file: File, options: ImportOptions = {}, review?: StatementReview) => {
    const form = importForm(file, options);
    if (review) form.append("review", JSON.stringify(review));
    return request<ImportResult>("/api/import", { method: "POST", body: form });
  },

  getLock: () => request<LockStatus>("/api/lock"),
  unlock: (password: string) =>
    request<LockStatus>("/api/lock/unlock", { method: "POST", body: JSON.stringify({ password }) }),
  lockNow: () => request<LockStatus>("/api/lock", { method: "POST" }),
  /** Sets the App lock's password, or changes it (`current` is then required). */
  setLockPassword: (next: string, current: string | null) =>
    request<LockStatus>("/api/lock", { method: "PUT", body: JSON.stringify({ new: next, current }) }),
  removeLock: (password: string) =>
    request<LockStatus>("/api/lock/remove", { method: "POST", body: JSON.stringify({ password }) }),

  getBackupLocation: () => request<{ directory: string; min_password: number }>("/api/backups"),

  /** No password saves a plain copy; a password saves an encrypted Backup. */
  saveBackup: (password: string | null) =>
    request<{ path: string; encrypted: boolean; size: number }>("/api/backups", {
      method: "POST",
      body: JSON.stringify({ password }),
    }),

  /** Saves a Spreadsheet copy of all data (a zip of CSV files) beside the Backups. */
  saveSpreadsheets: () => request<{ path: string }>("/api/spreadsheets", { method: "POST" }),
  /** The month's Monthly report, saved beside the Backups. */
  saveReport: (month: string, kind: "pdf" | "csv") =>
    request<{ path: string }>("/api/reports", { method: "POST", body: JSON.stringify({ month, kind }) }),

  /** Replaces all data with the Backup. `previous` is where the data as it was is saved. */
  restoreBackup: (file: File, password: string | null) => {
    const form = new FormData();
    form.append("file", file);
    if (password) form.append("password", password);
    return request<{ previous: string }>("/api/restore", { method: "POST", body: form });
  },
};
