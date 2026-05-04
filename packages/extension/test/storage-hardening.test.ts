import { afterEach, describe, expect, test, vi } from "vitest";

import {
  getStoredSettings,
  restrictLocalStorageAccessToTrustedContexts,
  updateStoredSettings,
} from "../src/background/storage.js";

const settingsKey = "codex.sidepanel.settings";

function installChromeStorageMock(initialSettings: Record<string, unknown> = {}) {
  const store = new Map<string, unknown>([[settingsKey, initialSettings]]);
  const setAccessLevel = vi.fn(async () => undefined);
  const local = {
    get: vi.fn(async (key: string) => ({ [key]: store.get(key) })),
    set: vi.fn(async (items: Record<string, unknown>) => {
      for (const [key, value] of Object.entries(items)) {
        store.set(key, value);
      }
    }),
    remove: vi.fn(async (keys: string | string[]) => {
      for (const key of Array.isArray(keys) ? keys : [keys]) {
        store.delete(key);
      }
    }),
    setAccessLevel,
  };
  const session = {
    get: vi.fn(async () => ({})),
    set: vi.fn(async () => undefined),
    remove: vi.fn(async () => undefined),
  };

  (globalThis as typeof globalThis & { chrome: unknown }).chrome = {
    storage: {
      local,
      session,
    },
  };
  return { store, local, setAccessLevel };
}

afterEach(() => {
  vi.restoreAllMocks();
  delete (globalThis as typeof globalThis & { chrome?: unknown }).chrome;
});

describe("storage hardening", () => {
  test("preserves disabled browser actions", async () => {
    installChromeStorageMock({ allowBrowserActions: false });

    await expect(getStoredSettings()).resolves.toMatchObject({ allowBrowserActions: false });
    await expect(updateStoredSettings({ uiTheme: "dark" })).resolves.toMatchObject({
      allowBrowserActions: false,
      uiTheme: "dark",
    });
  });

  test("persists browser action setting changes", async () => {
    const { store } = installChromeStorageMock({ allowBrowserActions: true });

    await updateStoredSettings({ allowBrowserActions: false });

    expect(store.get(settingsKey)).toMatchObject({ allowBrowserActions: false });
  });

  test("restricts chrome.storage.local to trusted extension contexts", async () => {
    const { setAccessLevel } = installChromeStorageMock();

    await restrictLocalStorageAccessToTrustedContexts();

    expect(setAccessLevel).toHaveBeenCalledWith({ accessLevel: "TRUSTED_CONTEXTS" });
  });
});
