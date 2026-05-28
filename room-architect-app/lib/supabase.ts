import { createClient } from "@supabase/supabase-js";

// Shared catalog DB — same table the Furniture Collector writes to.
export const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
);
