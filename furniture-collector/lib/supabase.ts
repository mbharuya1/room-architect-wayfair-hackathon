import { createClient } from "@supabase/supabase-js";

export const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
);

export type Furniture = {
  id: string;
  name: string;
  category: string;
  style: string;
  price: number;
  url: string;
  image_data: string | null;
  description: string | null;
  added_by: string | null;
  created_at: string;
};
