// Catalog is sourced ENTIRELY from the shared Supabase `furniture` table that
// the Furniture Collector app writes to. No hardcoded products.

import { supabase } from "@/lib/supabase";

export type Product = {
  id: string;
  name: string;
  category: string;
  style: string[];
  price: number;
  url: string; // real Wayfair product link from the collector
  description: string; // visual description, drives the room render
  image_data: string | null; // screenshot from the collector
  icon: string;
  accent: string;
};

const ICONS: Record<string, string> = {
  sofa: "🛋️", sectional: "🛋️", "accent chair": "🪑", ottoman: "🟤",
  "coffee table": "🟫", "side table": "⚪", rug: "🟧", "floor lamp": "💡",
  "table lamp": "🔆", "media console": "📺", bookshelf: "📚", bed: "🛏️",
  nightstand: "🗃️", dresser: "🗄️", "dining table": "🍽️", desk: "🪵",
  "wall art": "🖼️", plant: "🪴", curtains: "🪟",
};

function iconFor(c: string) {
  return ICONS[c] ?? "🛍️";
}

// deterministic muted accent per category
function accentFor(c: string) {
  const palette = ["#3a3f45", "#5c5046", "#6b4a2b", "#2f6b4f", "#4b4f54", "#7a6a4f"];
  let h = 0;
  for (let i = 0; i < c.length; i++) h = (h * 31 + c.charCodeAt(i)) >>> 0;
  return palette[h % palette.length];
}

type Row = {
  id: string; name: string | null; category: string | null; style: string | null;
  price: number | null; url: string | null; description: string | null; image_data: string | null;
};

function toProduct(r: Row): Product {
  const category = (r.category || "other").toLowerCase();
  return {
    id: r.id,
    name: r.name || "Item",
    category,
    style: r.style ? [String(r.style).toLowerCase()] : [],
    price: Number(r.price) || 0,
    url: r.url || "",
    description: r.description || r.name || "",
    image_data: r.image_data || null,
    icon: iconFor(category),
    accent: accentFor(category),
  };
}

export async function fetchCatalog(): Promise<Product[]> {
  // NOTE: do NOT select image_data here — the base64 screenshots are huge and
  // time out the query. The render uses descriptions and links use url.
  const { data } = await supabase
    .from("furniture")
    .select("id,name,category,style,price,url,description")
    .order("created_at", { ascending: false });
  const all = ((data as Row[]) || []).map(toProduct);

  // ENFORCE: only the most recently added lamp may ever be used. Rows are
  // ordered newest-first, so we keep the first lamp and drop every other lamp.
  let keptLamp = false;
  return all.filter((p) => {
    if (p.category.includes("lamp")) {
      if (keptLamp) return false;
      keptLamp = true;
    }
    return true;
  });
}

// Compact list for the model.
export function catalogForModel(rows: Product[]) {
  return rows.map((p) => ({
    id: p.id,
    name: p.name,
    category: p.category,
    style: p.style.join("/"),
    price: p.price,
  }));
}
