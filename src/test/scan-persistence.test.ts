import { describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, TablesInsert } from "@/integrations/supabase/types";
import { persistScan, ScanPersistenceError } from "@/lib/scan-persistence";

describe("scan persistence", () => {
  it("rejects database failures without exposing database details", async () => {
    const db = {
      from: () => ({
        insert: () => ({
          select: () => ({
            single: async () => ({
              data: null,
              error: { code: "23505", message: "private detail" },
            }),
          }),
        }),
      }),
    } as unknown as SupabaseClient<Database>;

    await expect(persistScan(db, {} as TablesInsert<"scans">)).rejects.toThrow(
      ScanPersistenceError,
    );
    await expect(persistScan(db, {} as TablesInsert<"scans">)).rejects.toThrow(
      "could not be saved",
    );
    await expect(persistScan(db, {} as TablesInsert<"scans">)).rejects.not.toThrow(
      "private detail",
    );
  });
});
