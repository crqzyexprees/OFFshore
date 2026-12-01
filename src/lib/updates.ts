import { useSyncExternalStore } from "react";
import { listen } from "@tauri-apps/api/event";
import { AvailableUpdate, inTauri, shell } from "./backend";

/** Where checking and installing an update has got to; shared by the banner and Settings. */
export type UpdateState =
  | { status: "idle" }
  | { status: "checking" }
  | { status: "current"; checkedAt: Date }
  | { status: "available"; update: AvailableUpdate; dismissed: boolean }
  | { status: "installing"; update: AvailableUpdate; downloaded: number; total: number | null }
  | { status: "error"; message: string; update?: AvailableUpdate };

let state: UpdateState = { status: "idle" };
const listeners = new Set<() => void>();
const set = (next: UpdateState) => {
  state = next;
  listeners.forEach((l) => l());
};

/** The current state, outside React. */
export const peekUpdates = () => state;

export const useUpdates = () =>
  useSyncExternalStore(
    (l) => (listeners.add(l), () => listeners.delete(l)),
    () => state
  );

const AUTO_CHECK_KEY = "splitlens.checkForUpdates";

/** Whether to check when the app starts (on unless turned off). */
export const autoCheck = {
  get: () => {
    try {
      return localStorage.getItem(AUTO_CHECK_KEY) !== "off";
    } catch {
      return true;
    }
  },
  set: (on: boolean) => {
    try {
      localStorage.setItem(AUTO_CHECK_KEY, on ? "on" : "off");
    } catch {
      /* not remembered; checks stay on */
    }
  },
};

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Asks GitHub for the latest release. `quiet` keeps a failed start-up check out of sight. */
export async function checkForUpdate({ quiet = false } = {}) {
  if (!inTauri || state.status === "checking" || state.status === "installing") return;
  set({ status: "checking" });
  try {
    const update = await shell.checkUpdate();
    set(update ? { status: "available", update, dismissed: false } : { status: "current", checkedAt: new Date() });
  } catch (e) {
    set(quiet ? { status: "idle" } : { status: "error", message: message(e) });
  }
}

export const dismissUpdate = () => {
  if (state.status === "available") set({ ...state, dismissed: true });
};

/** Downloads, verifies and installs the available update; the app restarts when it's done. */
export async function installUpdate() {
  if (state.status !== "available" && !(state.status === "error" && state.update)) return;
  const update = state.update!;
  set({ status: "installing", update, downloaded: 0, total: null });
  const stop = await listen<{ downloaded: number; total: number | null }>("update-progress", (e) => {
    if (state.status === "installing") set({ ...state, ...e.payload });
  });
  try {
    await shell.installUpdate(); // restarts on success, so this only returns on failure
  } catch (e) {
    set({ status: "error", message: message(e), update });
  } finally {
    stop();
  }
}
