import { useEffect, useState } from "react";
import { getVersion } from "@tauri-apps/api/app";
import { Download, RefreshCw, Sparkles, X } from "lucide-react";
import { inTauri, RELEASES_PAGE, shell } from "../lib/backend";
import { autoCheck, checkForUpdate, dismissUpdate, installUpdate, UpdateState, useUpdates } from "../lib/updates";
import { Card, CardTitle, buttonGhost, buttonPrimary } from "./ui";

const percent = (s: Extract<UpdateState, { status: "installing" }>) =>
  s.total ? ` ${Math.min(100, Math.round((s.downloaded / s.total) * 100))}%` : "";

/** Install, or open the download page when this copy can't replace itself. */
function InstallButton({ canInstall }: { canInstall: boolean }) {
  return canInstall ? (
    <button className={buttonPrimary} onClick={installUpdate}>
      <Download size={15} /> Install and restart
    </button>
  ) : (
    <button className={buttonPrimary} onClick={() => shell.openOutside(RELEASES_PAGE)}>
      <Download size={15} /> Download
    </button>
  );
}

/** Below the header: a newer version is out, or is being installed. */
export function UpdateBanner() {
  const s = useUpdates();
  useEffect(() => {
    if (autoCheck.get()) checkForUpdate({ quiet: true });
  }, []);

  if (s.status === "installing") {
    return (
      <div className="border-b border-line bg-surface">
        <div className="mx-auto flex max-w-7xl items-center gap-3 px-4 py-2.5 text-sm text-ink">
          <span className="h-4 w-4 animate-spin rounded-full border-2 border-current/30 border-t-current" />
          Installing SplitLens {s.update.version}…{percent(s)} SplitLens restarts when it's done.
        </div>
      </div>
    );
  }
  if (s.status !== "available" || s.dismissed) return null;
  return (
    <div className="border-b border-line bg-surface">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-3 px-4 py-2.5 text-sm">
        <Sparkles size={16} className="shrink-0 text-emerald-700 dark:text-emerald-400" />
        <span className="flex-1 text-ink">
          <span className="font-medium">SplitLens {s.update.version} is available.</span>{" "}
          <span className="text-muted">You have {s.update.current_version}.</span>
        </span>
        <button className={buttonGhost} onClick={() => shell.openOutside(RELEASES_PAGE)}>What's new</button>
        <InstallButton canInstall={s.update.can_install} />
        <button className="rounded-md p-1 text-faint hover:text-ink" onClick={dismissUpdate} aria-label="Not now" title="Not now">
          <X size={16} />
        </button>
      </div>
    </div>
  );
}

/** Settings: this version, checking now, and whether to check at start. */
export function UpdateSettings() {
  const s = useUpdates();
  const [version, setVersion] = useState<string | null>(null);
  const [auto, setAuto] = useState(autoCheck.get);
  useEffect(() => {
    if (inTauri) getVersion().then(setVersion, () => {});
  }, []);

  return (
    <Card className="p-6 space-y-3">
      <CardTitle
        actions={inTauri && (
          <button className={buttonGhost} onClick={() => checkForUpdate()} disabled={s.status === "checking" || s.status === "installing"}>
            <RefreshCw size={14} className={s.status === "checking" ? "animate-spin" : ""} /> Check for updates
          </button>
        )}
      >
        Updates
      </CardTitle>
      <p className="-mt-2 text-sm text-muted">
        {version ? <>You have SplitLens {version}. </> : null}
        Checking asks GitHub for the latest release; nothing about you or your data is sent. An update installs only if
        it's signed by SplitLens's key.
      </p>
      {!inTauri && <p className="text-sm text-muted">Updates are checked in the desktop app.</p>}
      {inTauri && (
        <label className="flex cursor-pointer items-center gap-2 text-sm text-ink">
          <input type="checkbox" checked={auto} onChange={(e) => (autoCheck.set(e.target.checked), setAuto(e.target.checked))} />
          Check for updates when SplitLens starts
        </label>
      )}
      {s.status === "current" && <p className="text-sm text-emerald-700 dark:text-emerald-400">You have the latest version.</p>}
      {s.status === "available" && (
        <div className="flex flex-wrap items-center gap-3">
          <p className="flex-1 text-sm text-ink">SplitLens {s.update.version} is available.</p>
          <InstallButton canInstall={s.update.can_install} />
        </div>
      )}
      {s.status === "installing" && <p className="text-sm text-ink">Installing {s.update.version}…{percent(s)}</p>}
      {s.status === "error" && (
        <div className="flex flex-wrap items-center gap-3">
          <p className="flex-1 text-sm text-red-600 dark:text-red-400">{s.message}</p>
          {s.update && <InstallButton canInstall={s.update.can_install} />}
        </div>
      )}
    </Card>
  );
}
