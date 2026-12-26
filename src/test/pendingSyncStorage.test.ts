import { beforeEach, describe, expect, it } from "vitest";
import {
  loadPendingSync,
  loadPendingSyncAsync,
  PENDING_SYNC_STORAGE_KEY,
  resetPendingSyncCacheForTests,
  savePendingSync,
} from "@/lib/pendingSyncStorage";

describe("pendingSyncStorage", () => {
  beforeEach(() => {
    resetPendingSyncCacheForTests();
    localStorage.removeItem(PENDING_SYNC_STORAGE_KEY);
  });

  it("keeps flush and UI on the same in-memory queue after hydrate", async () => {
    localStorage.setItem(
      PENDING_SYNC_STORAGE_KEY,
      JSON.stringify([
        {
          url: "https://example.supabase.co/rest/v1/attendance",
          method: "POST",
          body: "{}",
          createdAt: 1,
        },
      ]),
    );

    const hydrated = await loadPendingSyncAsync();
    expect(hydrated).toHaveLength(1);
    expect(loadPendingSync()).toHaveLength(1);

    savePendingSync([]);
    expect(loadPendingSync()).toHaveLength(0);
    expect(await loadPendingSyncAsync()).toHaveLength(0);
  });
});
