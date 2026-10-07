import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, TablesInsert } from "@/integrations/supabase/types";

export class ScanPersistenceError extends Error {
  constructor() {
    super("Analysis finished but could not be saved.");
    this.name = "ScanPersistenceError";
  }
}

export async function persistScan(
  db: SupabaseClient<Database>,
  values: TablesInsert<"scans">,
): Promise<string> {
  const { data, error } = await db.from("scans").insert(values).select("id").single();
  if (error || !data) {
    console.error("Scan persistence failed", { code: error?.code ?? "unknown" });
    throw new ScanPersistenceError();
  }
  return data.id;
}
