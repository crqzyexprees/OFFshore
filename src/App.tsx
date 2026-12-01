import { useEffect, useRef, useState } from "react";
import { db, Account, LOCKED_EVENT, LockStatus, Transaction } from "./lib/db";
import { LockScreen } from "./components/AppLock";
import { UpdateBanner } from "./components/Updates";
import { connectBackend, inTauri, reportUiReady, shell } from "./lib/backend";
import { Dashboard } from "./pages/Dashboard";
import { Transactions } from "./pages/Transactions";
import { Accounts } from "./pages/Accounts";
import { Statements } from "./pages/Statements";
import { Settings } from "./pages/Settings";
import { Budgets } from "./pages/Budgets";
import { Shared } from "./pages/Shared";
import { Links } from "./pages/Links";
import { People } from "./pages/People";
import { Groups } from "./pages/Groups";
import { ThemePreference, useThemePreference } from "./lib/theme";
import { Check, ChevronDown, Lock, LucideIcon, Monitor, Moon, Sun } from "lucide-react";

type Page =
  | "dashboard" | "transactions" | "budgeting" | "shared" | "links"
  | "statements" | "people" | "groups" | "accounts" | "settings";

const NAV: { id: Page; label: string }[] = [
  { id: "dashboard", label: "Dashboard" },
  { id: "transactions", label: "Transactions" },
  { id: "budgeting", label: "Budgeting" },
  { id: "shared", label: "Shared" },
  { id: "statements", label: "Statements" },
  { id: "accounts", label: "Accounts" },
  { id: "settings", label: "Settings" },
];

/** Sharing's pages, shown as tabs under Shared rather than in the top bar. */
const SHARED_TABS: { id: Page; label: string }[] = [
  { id: "shared", label: "Expenses" },
  { id: "links", label: "Links" },
  { id: "people", label: "People" },
  { id: "groups", label: "Groups" },
];

/** The top-bar item a page belongs to. */
const section = (page: Page): Page => (SHARED_TABS.some((t) => t.id === page) ? "shared" : page);

// The page lives in the URL hash, so a reload stays on it.
const pageFromHash = (): Page => {
  const id = window.location.hash.slice(1);
  return [...NAV, ...SHARED_TABS].some((item) => item.id === id) ? (id as Page) : "dashboard";
};

function App() {
  const [page, setPageState] = useState<Page>(pageFromHash);
  const setPage = (next: Page) => {
    window.location.hash = next;
    setPageState(next);
    if (next !== "shared") setSplitFrom(null); // a Purchase to split only follows you straight to Shared
  };
  // Set when another page asks Shared to open on the Splitwise import.
  const [splitwiseImport, setSplitwiseImport] = useState(false);
  // Set when Transactions asks Shared to split one of its Purchases.
  const [splitFrom, setSplitFrom] = useState<Transaction | null>(null);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [backend, setBackend] = useState<"connecting" | "ready" | Error>(
    "connecting"
  );

  const [lock, setLock] = useState<LockStatus | null>(null);

  const loadAccounts = () => db.getAccounts().then(setAccounts);

  const connect = () => {
    setBackend("connecting");
    connectBackend()
      .then(() => db.getLock())
      .then((status) => {
        setLock(status);
        setBackend("ready");
        if (!status.locked) loadAccounts();
      })
      .catch((e) => setBackend(e instanceof Error ? e : new Error(String(e))));
  };

  useEffect(() => {
    reportUiReady();
    connect();
    // Any request the backend refuses because it's locked brings up the lock screen.
    const locked = () => setLock((s) => (s ? { ...s, locked: true } : s));
    window.addEventListener(LOCKED_EVENT, locked);
    return () => window.removeEventListener(LOCKED_EVENT, locked);
  }, []);

  if (backend !== "ready") {
    return (
      <div className="min-h-screen bg-canvas flex items-center justify-center">
        {backend === "connecting" ? (
          <div className="flex flex-col items-center gap-3 text-muted">
            <div className="w-8 h-8 border-4 border-field border-t-ink rounded-full animate-spin" />
            <p className="text-sm">Starting…</p>
          </div>
        ) : (
          <div className="max-w-md bg-surface rounded-xl shadow-sm border border-line p-6 space-y-3">
            <p className="font-medium text-ink">Couldn't start the backend</p>
            <p className="text-sm text-red-600 dark:text-red-400 break-words">{backend.message}</p>
            {/* The shell only launches the backend once, so restart to retry. */}
            <button
              onClick={inTauri ? () => shell.restart() : connect}
              className="bg-accent hover:bg-accent-hover text-accent-ink px-3 py-1.5 rounded-lg text-sm font-medium"
            >
              {inTauri ? "Restart app" : "Retry"}
            </button>
          </div>
        )}
      </div>
    );
  }

  if (lock?.locked) {
    return (
      <LockScreen
        onUnlocked={() => {
          setLock({ ...lock, locked: false });
          loadAccounts();
        }}
      />
    );
  }

  return (
    <div className="min-h-screen bg-canvas">
      <header className="sticky top-0 z-30 border-b border-zinc-800 bg-black/95 text-white backdrop-blur">
        <div className="mx-auto flex h-14 max-w-7xl items-center gap-4 px-4">
          <button onClick={() => setPage("dashboard")} className="flex shrink-0 items-center gap-2 text-sm font-semibold">
            <Logo />
            SplitLens
          </button>
          {/* Tabs when they all fit; otherwise a menu, so no page is hidden off the edge. */}
          <PageMenu page={page} onChange={setPage} />
          <nav className="no-scrollbar hidden min-w-0 flex-1 items-center gap-1 overflow-x-auto text-sm text-zinc-400 min-[900px]:flex">
            {NAV.map((item) => (
              <button
                key={item.id}
                onClick={() => setPage(item.id)}
                aria-current={section(page) === item.id ? "page" : undefined}
                className={`shrink-0 rounded-md px-2.5 py-1.5 leading-none transition-colors ${
                  section(page) === item.id ? "bg-zinc-800 font-medium text-white" : "hover:bg-zinc-900 hover:text-white"
                }`}
              >
                {item.label}
              </button>
            ))}
          </nav>
          {lock?.set && (
            <button onClick={() => db.lockNow().then(setLock)} title="Lock SplitLens" aria-label="Lock SplitLens"
              className="shrink-0 rounded-md p-1.5 text-zinc-400 hover:bg-zinc-900 hover:text-white">
              <Lock size={16} />
            </button>
          )}
          <ThemeSwitch />
        </div>
      </header>
      {inTauri && <UpdateBanner />}

      <main className="mx-auto max-w-7xl px-4 py-6">
        {section(page) === "shared" && <SharedTabs page={page} onChange={setPage} />}
        {page === "dashboard" && <Dashboard onImport={() => setPage("statements")} onGo={setPage} />}
        {page === "transactions" && (
          <Transactions
            accounts={accounts}
            onImport={() => setPage("statements")}
            onSplit={(tx) => {
              setSplitFrom(tx);
              setPage("shared");
              window.scrollTo({ top: 0 });
            }}
            onShared={() => setPage("shared")}
          />
        )}
        {page === "budgeting" && <Budgets />}
        {page === "shared" && (
          <Shared
            key={`${splitwiseImport}-${splitFrom?.id ?? ""}`}
            startImport={splitwiseImport}
            onImportClosed={() => setSplitwiseImport(false)}
            fromCharge={splitFrom}
            onChargeUsed={() => setSplitFrom(null)}
            onLinks={() => setPage("links")}
            onPeople={() => setPage("people")}
          />
        )}
        {page === "links" && (
          <Links
            onImportSplitwise={() => {
              setSplitwiseImport(true);
              setPage("shared");
            }}
          />
        )}
        {page === "people" && <People />}
        {page === "groups" && <Groups onPeople={() => setPage("people")} />}
        {page === "statements" && <Statements accounts={accounts} />}
        {page === "accounts" && <Accounts accounts={accounts} onChange={loadAccounts} />}
        {page === "settings" && <Settings lock={lock} onLockChange={setLock} />}
      </main>
    </div>
  );
}

function SharedTabs({ page, onChange }: { page: Page; onChange: (page: Page) => void }) {
  return (
    <div role="tablist" aria-label="Shared" className="no-scrollbar mb-6 flex gap-1 overflow-x-auto border-b border-line">
      {SHARED_TABS.map((tab) => (
        <button
          key={tab.id}
          role="tab"
          aria-selected={page === tab.id}
          onClick={() => onChange(tab.id)}
          className={`-mb-px shrink-0 border-b-2 px-3 py-2 text-sm transition-colors ${
            page === tab.id ? "border-ink font-medium text-ink" : "border-transparent text-muted hover:text-ink"
          }`}
        >
          {tab.label}
        </button>
      ))}
    </div>
  );
}

function PageMenu({ page, onChange }: { page: Page; onChange: (page: Page) => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", close);
    };
  }, [open]);

  return (
    <div ref={ref} className="relative flex-1 min-[900px]:hidden">
      <button
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="menu"
        aria-expanded={open}
        className="inline-flex items-center gap-1.5 rounded-md bg-zinc-800 px-2.5 py-1.5 text-sm font-medium leading-none text-white"
      >
        {NAV.find((item) => item.id === section(page))?.label}
        <ChevronDown size={14} className={`transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <div role="menu" className="absolute left-0 top-full z-40 mt-2 w-56 rounded-xl border border-zinc-800 bg-zinc-950 p-1.5 shadow-xl">
          {NAV.map((item) => (
            <button
              key={item.id}
              role="menuitem"
              onClick={() => {
                onChange(item.id);
                setOpen(false);
              }}
              className={`flex w-full items-center justify-between rounded-md px-3 py-2 text-left text-sm ${
                section(page) === item.id ? "bg-zinc-800 font-medium text-white" : "text-zinc-300 hover:bg-zinc-900 hover:text-white"
              }`}
            >
              {item.label}
              {section(page) === item.id && <Check size={14} />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** Two bars, one bright and one dim: a split. */
function Logo() {
  return (
    <span className="flex h-7 w-7 items-center justify-center rounded-md border border-zinc-700 bg-zinc-950 shadow-sm">
      <span className="relative block h-4 w-4">
        <span className="absolute left-0 top-0 h-4 w-1.5 rounded-full bg-white" />
        <span className="absolute right-0 top-0 h-4 w-1.5 rounded-full bg-zinc-500" />
      </span>
    </span>
  );
}

const THEMES: { id: ThemePreference; label: string; icon: LucideIcon }[] = [
  { id: "system", label: "System", icon: Monitor },
  { id: "light", label: "Light", icon: Sun },
  { id: "dark", label: "Dark", icon: Moon },
];

function ThemeSwitch() {
  const [theme, setTheme] = useThemePreference();
  return (
    <div className="flex shrink-0 rounded-md border border-zinc-700 bg-zinc-950 p-0.5" role="radiogroup" aria-label="Theme">
      {THEMES.map((t) => (
        <button
          key={t.id}
          role="radio"
          aria-checked={theme === t.id}
          onClick={() => setTheme(t.id)}
          title={`${t.label} theme`}
          aria-label={`${t.label} theme`}
          className={`flex h-7 w-7 items-center justify-center rounded transition-colors ${
            theme === t.id ? "bg-zinc-800 text-white" : "text-zinc-500 hover:text-white"
          }`}
        >
          <t.icon size={14} />
        </button>
      ))}
    </div>
  );
}

export default App;
