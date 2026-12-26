import { beforeEach, describe, expect, it, vi } from "vitest";

const maybeSingle = vi.fn();
const eq = vi.fn(() => ({ maybeSingle }));
const select = vi.fn(() => ({ eq }));
const from = vi.fn(() => ({ select }));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: { from },
}));

describe("fetchSessionProfile", () => {
  beforeEach(() => {
    vi.resetModules();
    maybeSingle.mockReset();
    eq.mockClear();
    select.mockClear();
    from.mockClear();
    maybeSingle.mockResolvedValue({
      data: {
        role: "ADMIN",
        school_id: "school-1",
        support_context_school_id: null,
        full_name: "Ana",
        phone: null,
        language: "pt",
        is_active: true,
      },
      error: null,
    });
  });

  it("deduplicates concurrent session profile reads", async () => {
    const { fetchSessionProfile } = await import("@/lib/sessionProfile");
    const [a, b, c] = await Promise.all([
      fetchSessionProfile("user-1"),
      fetchSessionProfile("user-1"),
      fetchSessionProfile("user-1"),
    ]);

    expect(from).toHaveBeenCalledTimes(1);
    expect(a?.role).toBe("ADMIN");
    expect(b?.school_id).toBe("school-1");
    expect(c?.full_name).toBe("Ana");
  });
});
