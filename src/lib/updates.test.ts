import { beforeEach, describe, expect, it, vi } from "vitest";

const shell = { checkUpdate: vi.fn(), installUpdate: vi.fn() };
let progress: ((e: { payload: { downloaded: number; total: number | null } }) => void) | null = null;
vi.mock("./backend", () => ({ inTauri: true, shell }));
vi.mock("@tauri-apps/api/event", () => ({
  listen: vi.fn(async (_name: string, handler: typeof progress) => ((progress = handler), () => (progress = null))),
}));

const update = { version: "0.3.0", current_version: "0.2.0", notes: null, can_install: true };

describe("updates", () => {
  let u: typeof import("./updates");
  beforeEach(async () => {
    vi.resetModules();
    shell.checkUpdate.mockReset();
    shell.installUpdate.mockReset();
    u = await import("./updates");
  });

  it("finds an update, then installs it with progress", async () => {
    const seen: string[] = [];
    shell.checkUpdate.mockResolvedValue(update);
    shell.installUpdate.mockImplementation(async () => {
      progress?.({ payload: { downloaded: 50, total: 100 } });
      seen.push("installed");
      throw new Error("restart refused in test"); // a real install restarts and never returns
    });
    await u.checkForUpdate();
    expect(u.peekUpdates()).toMatchObject({ status: "available", update, dismissed: false });
    u.dismissUpdate();
    expect(u.peekUpdates()).toMatchObject({ dismissed: true });
    await u.installUpdate();
    expect(seen).toEqual(["installed"]);
    // A failed install says why and still offers the update.
    expect(u.peekUpdates()).toMatchObject({ status: "error", message: "restart refused in test", update });
  });

  it("says when it's the latest version", async () => {
    shell.checkUpdate.mockResolvedValue(null);
    await u.checkForUpdate();
    expect(u.peekUpdates().status).toBe("current");
  });

  it("a failed start-up check stays quiet; a requested one says why", async () => {
    shell.checkUpdate.mockRejectedValue(new Error("offline"));
    await u.checkForUpdate({ quiet: true });
    expect(u.peekUpdates().status).toBe("idle");
    await u.checkForUpdate();
    expect(u.peekUpdates()).toMatchObject({ status: "error", message: "offline" });
  });
});
