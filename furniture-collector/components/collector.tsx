"use client";

import { useEffect, useState } from "react";
import { supabase, type Furniture } from "@/lib/supabase";

const CATEGORY_ORDER = [
  "sofa", "sectional", "accent chair", "ottoman", "coffee table", "side table",
  "rug", "floor lamp", "table lamp", "media console", "bookshelf",
  "bed", "nightstand", "dresser", "dining table", "desk", "wall art", "plant", "curtains",
];

function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result as string);
    r.onerror = reject;
    r.readAsDataURL(file);
  });
}

async function analyze(image: string) {
  try {
    const res = await fetch("/api/analyze", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ image }),
    });
    return res.ok ? await res.json() : {};
  } catch {
    return {};
  }
}

export function Collector() {
  const [tab, setTab] = useState<"add" | "catalog">("add");
  const [addedBy, setAddedBy] = useState("");

  // single-add form
  const [url, setUrl] = useState("");
  const [preview, setPreview] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [price, setPrice] = useState("");
  const [category, setCategory] = useState("");
  const [style, setStyle] = useState("");
  const [description, setDescription] = useState("");
  const [analyzing, setAnalyzing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // batch
  const [batchTotal, setBatchTotal] = useState(0);
  const [batchDone, setBatchDone] = useState(0);

  const [items, setItems] = useState<Furniture[]>([]);

  useEffect(() => {
    setAddedBy(localStorage.getItem("collector_name") || "");
    loadItems();
  }, []);

  async function loadItems() {
    const { data } = await supabase
      .from("furniture")
      .select("*")
      .order("created_at", { ascending: false });
    setItems((data as Furniture[]) || []);
  }

  function reset() {
    setUrl(""); setPreview(null); setName(""); setPrice(""); setCategory(""); setStyle(""); setDescription("");
  }

  async function onFiles(files: FileList | null) {
    if (!files || files.length === 0) return;
    setError(null);
    if (files.length === 1) {
      // single: preview + analyze, let user add/confirm link, then Save
      const durl = await fileToDataUrl(files[0]);
      setPreview(durl);
      setAnalyzing(true);
      const d = await analyze(durl);
      if (d.name) setName(d.name);
      if (d.price != null) setPrice(String(d.price));
      if (d.category) setCategory(d.category);
      if (d.style) setStyle(d.style);
      if (d.description) setDescription(d.description);
      if (d.url) setUrl(d.url);
      setAnalyzing(false);
      return;
    }
    // batch: analyze + save each automatically
    localStorage.setItem("collector_name", addedBy);
    const arr = Array.from(files);
    setBatchTotal(arr.length);
    setBatchDone(0);
    for (const f of arr) {
      const durl = await fileToDataUrl(f);
      const d = await analyze(durl);
      await supabase.from("furniture").insert({
        name: d.name || null,
        category: d.category || null,
        style: d.style || null,
        description: d.description || null,
        price: d.price != null ? Number(d.price) : null,
        url: d.url || null,
        image_data: durl,
        added_by: addedBy || null,
      });
      setBatchDone((n) => n + 1);
    }
    setBatchTotal(0);
    await loadItems();
    setTab("catalog");
  }

  async function save() {
    setError(null);
    if (!preview) { setError("Upload a screenshot first."); return; }
    setSaving(true);
    localStorage.setItem("collector_name", addedBy);
    const { error } = await supabase.from("furniture").insert({
      name, category, style, description,
      price: price ? Number(price) : null,
      url, image_data: preview, added_by: addedBy || null,
    });
    setSaving(false);
    if (error) { setError(error.message); return; }
    reset();
    loadItems();
  }

  async function remove(id: string) {
    await supabase.from("furniture").delete().eq("id", id);
    loadItems();
  }

  const label = "mb-1.5 block text-[11px] font-semibold uppercase tracking-[0.08em] text-zinc-500";
  const input = "w-full rounded-lg border border-white/10 bg-[#09090b] px-3 py-2.5 text-sm text-zinc-100 transition focus:border-white/25 focus:outline-none";

  // counts + grouping for catalog
  const counts: Record<string, number> = {};
  for (const it of items) counts[it.category || "other"] = (counts[it.category || "other"] || 0) + 1;
  const groupOrder = [
    ...CATEGORY_ORDER.filter((c) => counts[c]),
    ...Object.keys(counts).filter((c) => !CATEGORY_ORDER.includes(c)),
  ];

  return (
    <div className="min-h-screen bg-[#09090b] text-zinc-100">
      <header className="border-b border-white/[0.06]">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-4 px-5 py-4">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.15em] text-zinc-500">Room Architect</p>
            <h1 className="text-xl font-bold tracking-tight">Furniture Collector</h1>
          </div>
          <div className="flex items-center gap-3">
            <div className="flex rounded-full border border-white/10 p-1">
              {(["add", "catalog"] as const).map((t) => (
                <button
                  key={t}
                  onClick={() => setTab(t)}
                  className={`rounded-full px-4 py-1.5 text-sm font-medium capitalize transition ${
                    tab === t ? "bg-white text-black" : "text-zinc-400 hover:text-white"
                  }`}
                >
                  {t === "catalog" ? `Catalog (${items.length})` : "Add"}
                </button>
              ))}
            </div>
            <input
              value={addedBy}
              onChange={(e) => setAddedBy(e.target.value)}
              placeholder="Your name"
              className="w-32 rounded-lg border border-white/10 bg-[#09090b] px-3 py-2 text-sm text-zinc-100 focus:border-white/25 focus:outline-none"
            />
          </div>
        </div>
      </header>

      {tab === "add" && (
        <main className="mx-auto max-w-xl px-5 py-6">
          <div className="space-y-4 rounded-2xl border border-white/[0.06] bg-[#111113] p-5">
            <div>
              <label className={label}>Screenshots</label>
              <label className="flex min-h-[150px] cursor-pointer items-center justify-center overflow-hidden rounded-xl border border-dashed border-white/10 bg-[#09090b] transition hover:border-white/25">
                {preview ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={preview} alt="preview" className="max-h-56 w-full object-contain" />
                ) : (
                  <span className="px-4 py-10 text-center text-sm text-zinc-500">
                    Upload one or more product screenshots
                    <br />
                    <span className="text-xs text-zinc-600">(select multiple to batch-add)</span>
                  </span>
                )}
                <input type="file" accept="image/*" multiple className="hidden" onChange={(e) => onFiles(e.target.files)} />
              </label>
              {analyzing && <p className="mt-2 text-xs text-zinc-500">Reading details from the screenshot…</p>}
              {batchTotal > 0 && (
                <p className="mt-2 text-xs text-zinc-400">Processing {batchDone}/{batchTotal}…</p>
              )}
            </div>

            {preview && !analyzing && (name || price || category) && (
              <div className="rounded-lg border border-white/10 bg-[#09090b] p-3">
                <div className="flex items-start justify-between gap-2">
                  <p className="text-sm font-semibold leading-tight">{name || "Unnamed product"}</p>
                  {price && <span className="shrink-0 text-sm font-bold text-[#FF5C28]">${price}</span>}
                </div>
                <p className="mt-0.5 text-xs text-zinc-500">{[category, style].filter(Boolean).join(" · ") || "—"}</p>
                {description && <p className="mt-1 text-xs text-zinc-400">{description}</p>}
                <p className="mt-1.5 text-[11px] text-zinc-600">
                  {url ? "link detected in screenshot" : "no link in screenshot — paste it below"}
                </p>
              </div>
            )}

            <div>
              <label className={label}>Link <span className="text-zinc-600">(optional)</span></label>
              <input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="auto-read from screenshot, or paste it" className={input} />
            </div>

            {error && <p className="rounded-lg border border-red-900/50 bg-red-950/40 px-3 py-2 text-xs text-red-400">{error}</p>}

            <button
              onClick={save}
              disabled={saving || analyzing || !preview}
              className="w-full rounded-xl bg-white py-3 text-sm font-semibold text-black transition hover:opacity-90 disabled:opacity-40"
            >
              {saving ? "Saving…" : "Save to catalog"}
            </button>
          </div>
        </main>
      )}

      {tab === "catalog" && (
        <main className="mx-auto max-w-5xl px-5 py-6">
          {/* counts */}
          <div className="mb-6 flex flex-wrap gap-2">
            <span className="rounded-full bg-white px-3 py-1 text-xs font-bold text-black">{items.length} total</span>
            {groupOrder.map((c) => (
              <button
                key={c}
                onClick={() => document.getElementById(`grp-${c}`)?.scrollIntoView({ behavior: "smooth" })}
                className="rounded-full border border-white/10 px-3 py-1 text-xs text-zinc-400 hover:border-white/25"
              >
                {c} <span className="text-zinc-600">{counts[c]}</span>
              </button>
            ))}
          </div>

          {items.length === 0 && <p className="text-sm text-zinc-500">Nothing yet. Add products in the Add tab.</p>}

          {groupOrder.map((c) => (
            <section key={c} id={`grp-${c}`} className="mb-8">
              <h2 className="mb-3 text-sm font-bold uppercase tracking-wide text-zinc-300">
                {c} <span className="text-zinc-600">· {counts[c]}</span>
              </h2>
              <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-4">
                {items.filter((it) => (it.category || "other") === c).map((it) => (
                  <div key={it.id} className="overflow-hidden rounded-xl border border-white/[0.06] bg-[#111113]">
                    {it.image_data && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={it.image_data} alt={it.name} className="h-32 w-full object-cover" />
                    )}
                    <div className="space-y-1 p-3">
                      <div className="flex items-start justify-between gap-2">
                        <span className="text-xs font-semibold leading-tight">{it.name || "Unnamed"}</span>
                        <span className="shrink-0 text-xs font-bold text-[#FF5C28]">{it.price ? `$${it.price}` : "—"}</span>
                      </div>
                      <p className="text-[11px] text-zinc-500">{it.style || ""}{it.added_by ? ` · ${it.added_by}` : ""}</p>
                      <div className="flex items-center gap-3 pt-1">
                        {it.url ? (
                          <a href={it.url} target="_blank" rel="noreferrer" className="text-[11px] text-zinc-300 underline hover:text-white">listing</a>
                        ) : (
                          <span className="text-[11px] text-zinc-600">no link</span>
                        )}
                        <button onClick={() => remove(it.id)} className="text-[11px] text-zinc-600 hover:text-red-400">remove</button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          ))}
        </main>
      )}
    </div>
  );
}
