import { FormEvent, useState } from "react";
import { Lock } from "lucide-react";
import { db, LockStatus } from "../lib/db";
import { Card, CardTitle, buttonGhost, buttonPrimary, field } from "./ui";

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Shown instead of the app while it's locked. */
export function LockScreen({ onUnlocked }: { onUnlocked: () => void }) {
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await db.unlock(password);
      onUnlocked();
    } catch (err) {
      setError(errorText(err));
      setPassword("");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-canvas p-4">
      <form onSubmit={submit} className="w-full max-w-sm space-y-4 rounded-2xl border border-line bg-surface p-6 shadow-sm">
        <div className="flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-full bg-surface-muted text-ink">
            <Lock size={18} />
          </span>
          <div>
            <p className="font-semibold text-ink">SplitLens is locked</p>
            <p className="text-sm text-muted">Enter your password to continue.</p>
          </div>
        </div>
        <input type="password" className={`w-full ${field}`} value={password} autoFocus aria-label="Password"
          onChange={(e) => setPassword(e.target.value)} placeholder="Password" />
        {error && <p className="text-sm text-red-600 dark:text-red-400">{error}</p>}
        <button className={`w-full ${buttonPrimary} justify-center`} disabled={busy || !password}>
          {busy ? "Checking…" : "Unlock"}
        </button>
      </form>
    </div>
  );
}

type Mode = null | "set" | "change" | "remove";

/** Settings: set, change or remove the App lock's password, or lock now. */
export function AppLockSettings({ status, onChange }: { status: LockStatus | null; onChange: (s: LockStatus) => void }) {
  const [mode, setMode] = useState<Mode>(null);
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const open = (m: Mode) => {
    setMode(m);
    setCurrent("");
    setNext("");
    setConfirm("");
    setError(null);
    setNotice(null);
  };

  const min = status?.min_password ?? 6;
  const needsNew = mode === "set" || mode === "change";
  const mismatch = needsNew && confirm !== "" && next !== confirm;
  const ready = (mode === "set" || current) && (!needsNew || (next.length >= min && next === confirm));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!ready) return;
    setBusy(true);
    setError(null);
    try {
      const s = mode === "remove" ? await db.removeLock(current) : await db.setLockPassword(next, mode === "change" ? current : null);
      onChange(s);
      setNotice(mode === "set" ? "App lock is on. SplitLens will ask for this password when it starts."
        : mode === "change" ? "Password changed." : "App lock is off.");
      setMode(null);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card className="p-6 space-y-3">
      <CardTitle
        actions={status?.set && mode === null && (
          <button className={buttonGhost} onClick={() => db.lockNow().then(onChange, (e) => setError(errorText(e)))}>
            <Lock size={14} /> Lock now
          </button>
        )}
      >
        App lock
      </CardTitle>
      <p className="-mt-2 text-sm text-muted">
        Ask for a password when SplitLens starts, to keep others using this computer out of it. It doesn't encrypt your
        data on disk: for that, use an encrypted Backup or your computer's disk encryption. If you forget the password,
        delete <span className="font-mono break-all">~/.local/share/splitlens/app-lock.json</span>.
      </p>

      {mode === null && (
        <div className="flex flex-wrap items-center gap-2">
          <span className={`text-sm font-medium ${status?.set ? "text-emerald-700 dark:text-emerald-400" : "text-muted"}`}>
            {status === null ? "…" : status.set ? "On" : "Off"}
          </span>
          <span className="flex-1" />
          {status && !status.set && <button className={buttonPrimary} onClick={() => open("set")}>Set a password</button>}
          {status?.set && (
            <>
              <button className={buttonGhost} onClick={() => open("change")}>Change password</button>
              <button className={buttonGhost} onClick={() => open("remove")}>Turn off</button>
            </>
          )}
        </div>
      )}

      {mode !== null && (
        <form onSubmit={submit} noValidate className="space-y-2">
          {mode !== "set" && (
            <input type="password" className={`w-full ${field}`} placeholder="Current password" aria-label="Current password"
              value={current} onChange={(e) => setCurrent(e.target.value)} autoFocus />
          )}
          {needsNew && (
            <>
              <input type="password" className={`w-full ${field}`} placeholder={`New password (at least ${min} characters)`}
                aria-label="New password" value={next} onChange={(e) => setNext(e.target.value)} autoFocus={mode === "set"} />
              <input type="password" className={`w-full ${field} ${mismatch ? "border-red-500" : ""}`} placeholder="Type it again"
                aria-label="Confirm new password" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
              {mismatch && <p className="text-sm text-red-600 dark:text-red-400">The passwords don't match.</p>}
            </>
          )}
          <div className="flex gap-2">
            <button className={buttonPrimary} disabled={busy || !ready}>
              {mode === "set" ? "Turn on" : mode === "change" ? "Change password" : "Turn off"}
            </button>
            <button type="button" className={buttonGhost} onClick={() => open(null)}>Cancel</button>
          </div>
        </form>
      )}
      {error && <p className="text-sm text-red-600 dark:text-red-400">{error}</p>}
      {notice && <p className="text-sm text-emerald-700 dark:text-emerald-400">{notice}</p>}
    </Card>
  );
}
