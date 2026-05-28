"use client";

import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport } from "ai";
import { useEffect, useMemo, useRef, useState } from "react";
import { fetchCatalog, type Product } from "@/lib/catalog";
import { supabase } from "@/lib/supabase";

function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

type ChosenItem = { id: string; reason: string };
type Plan = {
  roomType?: string;
  detectedStyle?: string;
  summary?: string;
  painPoints?: string[];
  scoreBefore?: number;
  scoreAfter?: number;
  suggestions?: string[];
  items: ChosenItem[];
};

// Link to a Wayfair search pre-filtered to this category + a price ceiling,
// so results are always real, in-stock, and within budget.
function wayfairSearch(p: Product) {
  // Prefer the exact product link saved in the collector.
  if (p.url) return p.url;
  const ceil = Math.ceil((p.price + 50) / 50) * 50;
  const term = `${p.style[0] || ""} ${p.category} under $${ceil}`.trim();
  return `https://www.wayfair.com/keyword.php?keyword=${encodeURIComponent(term)}`;
}

// Approximate where each category sits in a typical room photo, so the
// clickable pins land roughly on the matching furniture in the render.
function hotspotPos(category: string, idx: number) {
  const map: Record<string, { x: number; y: number }> = {
    bed: { x: 50, y: 64 },
    sofa: { x: 46, y: 66 },
    sectional: { x: 46, y: 66 },
    "accent chair": { x: 24, y: 70 },
    "coffee table": { x: 52, y: 80 },
    rug: { x: 50, y: 90 },
    "floor lamp": { x: 16, y: 50 },
    "table lamp": { x: 80, y: 56 },
    "wall art": { x: 50, y: 24 },
    plant: { x: 86, y: 58 },
    "media console": { x: 26, y: 64 },
    nightstand: { x: 74, y: 64 },
    desk: { x: 30, y: 64 },
    "dining table": { x: 50, y: 70 },
    curtains: { x: 64, y: 30 },
  };
  return map[category] ?? { x: 18 + ((idx * 19) % 66), y: 52 };
}

function ProductCard({ product, reason }: { product: Product; reason: string }) {
  return (
    <a
      href={wayfairSearch(product)}
      target="_blank"
      rel="noreferrer"
      className="block overflow-hidden rounded-2xl border border-white/[0.06] bg-zinc-900 transition hover:border-[#FF5C28]"
    >
      {product.image_data ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={product.image_data} alt={product.name} className="h-28 w-full object-cover" />
      ) : (
        <div
          className="flex h-28 items-center justify-center text-5xl"
          style={{ background: `linear-gradient(135deg, ${product.accent}, #18181b)` }}
        >
          {product.icon}
        </div>
      )}
      <div className="space-y-2 p-4">
        <div className="flex items-start justify-between gap-2">
          <h3 className="text-sm font-semibold leading-tight text-white">
            {product.name}
          </h3>
          <span className="shrink-0 rounded-full bg-[#FF5C28] px-2 py-0.5 text-xs font-bold text-black">
            ${product.price}
          </span>
        </div>
        <div className="flex flex-wrap gap-1">
          {product.style.map((s) => (
            <span
              key={s}
              className="rounded-full border border-zinc-700 px-2 py-0.5 text-[10px] uppercase tracking-wide text-zinc-400"
            >
              {s}
            </span>
          ))}
        </div>
        <p className="text-xs text-zinc-500">{product.dimensions}</p>
        <p className="border-t border-white/[0.06] pt-2 text-xs leading-relaxed text-zinc-300">
          <span className="font-medium text-[#FF5C28]">Why: </span>
          {reason}
        </p>
      </div>
    </a>
  );
}

export function RoomDesigner() {
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [budget, setBudget] = useState(2500);
  const [style, setStyle] = useState("auto");
  const [brief, setBrief] = useState("");
  const fileInputRef = useRef<HTMLInputElement>(null);

  // AI room render state
  const [rendering, setRendering] = useState(false);
  const [renderedUrl, setRenderedUrl] = useState<string | null>(null);
  const [renderError, setRenderError] = useState<string | null>(null);
  const [showBefore, setShowBefore] = useState(false);
  const [progress, setProgress] = useState(0);
  const [instruction, setInstruction] = useState("");
  const [roomType, setRoomType] = useState("auto");
  const [vibes, setVibes] = useState<string[]>([]);
  const autoRenderRef = useRef(false);
  const QUICK_EDITS = ["Warmer lighting", "Make it cozier", "Lighter couch", "Add more plants", "Moodier and darker"];
  const ROOM_TYPES = ["auto", "living room", "bedroom", "home office", "dining room", "nursery"];
  const VIBES = ["Cozy", "Minimal", "Warm", "Airy", "Bold", "Earthy"];

  function toggleVibe(v: string) {
    setVibes((cur) => (cur.includes(v) ? cur.filter((x) => x !== v) : [...cur, v]));
  }

  const STYLES = ["auto", "mid-century", "scandinavian", "modern", "boho", "industrial", "traditional"];

  const transport = useMemo(
    () =>
      new DefaultChatTransport({
        api: "/api/chat",
        body: { mode: "design" },
      }),
    [],
  );

  const { messages, sendMessage, status, error } = useChat({ transport });
  const isBusy = status === "streaming" || status === "submitted";

  // Catalog comes ONLY from the shared Furniture Collector DB (Supabase).
  const [catalog, setCatalog] = useState<Product[]>([]);
  useEffect(() => {
    fetchCatalog().then(setCatalog);
  }, []);
  const byId = useMemo(() => new Map(catalog.map((p) => [p.id, p])), [catalog]);

  // Walk all assistant message parts to build the live activity + final plan.
  const { activity, plan } = useMemo(() => {
    const activity: { kind: "search" | "note"; text: string }[] = [];
    let plan: Plan | null = null;
    for (const m of messages) {
      if (m.role !== "assistant") continue;
      for (const part of m.parts as Array<Record<string, unknown>>) {
        const type = part.type as string;
        if (type === "text" && (part.text as string)?.trim()) {
          activity.push({ kind: "note", text: part.text as string });
        } else if (type === "tool-searchProducts") {
          const input = (part.input ?? {}) as Record<string, unknown>;
          const bits = [input.style, input.category, input.maxPrice ? `under $${input.maxPrice}` : null]
            .filter(Boolean)
            .join(" · ");
          activity.push({ kind: "search", text: `Searching catalog: ${bits || "all items"}` });
        } else if (type === "tool-proposeFurnishing") {
          const input = (part.input ?? {}) as Record<string, unknown>;
          if (input && Array.isArray(input.items)) {
            plan = {
              roomType: input.roomType as string,
              detectedStyle: input.detectedStyle as string,
              summary: input.summary as string,
              painPoints: Array.isArray(input.painPoints) ? (input.painPoints as string[]) : undefined,
              scoreBefore: typeof input.scoreBefore === "number" ? (input.scoreBefore as number) : undefined,
              scoreAfter: typeof input.scoreAfter === "number" ? (input.scoreAfter as number) : undefined,
              suggestions: Array.isArray(input.suggestions) ? (input.suggestions as string[]) : undefined,
              items: (input.items as ChosenItem[]).filter((it) => byId.get(it.id)),
            };
          }
        }
      }
    }
    return { activity, plan };
  }, [messages, byId]);

  const total = plan
    ? plan.items.reduce((s, it) => s + (byId.get(it.id)?.price ?? 0), 0)
    : 0;
  const underBudget = total <= budget;
  const pct = Math.min(100, Math.round((total / budget) * 100));

  async function handleFile(file: File | null) {
    setImageFile(file);
    setPreview(file ? await fileToDataUrl(file) : null);
  }

  async function furnish() {
    if (!imageFile) return;
    setRenderedUrl(null);
    setRenderError(null);
    autoRenderRef.current = false;
    const url = await fileToDataUrl(imageFile);
    const stylePref =
      style === "auto"
        ? "Read the room's bones from the photo and choose the most flattering style to redesign it into."
        : `The user's DESIRED style is ${style}. Redesign the room into a ${style} style and report it as such.`;
    const roomPref = roomType === "auto" ? "" : ` It is a ${roomType}.`;
    const vibePref = vibes.length ? ` Desired vibe: ${vibes.join(", ").toLowerCase()}.` : "";
    const briefPref = brief.trim()
      ? ` What I want: "${brief.trim()}". Honor this using items that exist in the catalog.`
      : "";
    sendMessage({
      parts: [
        { type: "file", mediaType: imageFile.type || "image/jpeg", url, filename: imageFile.name },
        {
          type: "text",
          text: `Furnish this room. My total budget is $${budget}. ${stylePref}${roomPref}${vibePref}${briefPref} Recommend cohesive Wayfair products that fit the space and stay under budget.`,
        },
      ],
    });
  }

  async function renderRoom() {
    if (!preview || !plan) return;
    setRendering(true);
    setRenderError(null);
    setShowBefore(false);
    try {
      // Use each product's visual description so the render matches the real item.
      const products = plan.items
        .map((it) => {
          const p = byId.get(it.id);
          return p ? p.description || p.name : null;
        })
        .filter(Boolean) as string[];

      // Pull the actual product screenshots for the chosen items (small query)
      // so the render reproduces the real products, not invented look-alikes.
      const ids = plan.items.map((it) => it.id);
      const { data: imgs } = await supabase
        .from("furniture")
        .select("id,image_data")
        .in("id", ids);
      const productImages = ((imgs as { image_data: string | null }[]) || [])
        .map((r) => r.image_data)
        .filter(Boolean) as string[];

      const res = await fetch("/api/render", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          image: preview,
          style: plan.detectedStyle || style,
          roomType: plan.roomType || "",
          products,
          productImages,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Render failed");
      setRenderedUrl(data.imageUrl);
    } catch (e) {
      setRenderError(e instanceof Error ? e.message : "Render failed");
    } finally {
      setRendering(false);
    }
  }

  async function refineRoom(text: string) {
    if (!renderedUrl || !text.trim() || rendering) return;
    setRendering(true);
    setRenderError(null);
    setShowBefore(false);
    try {
      const res = await fetch("/api/render", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ image: renderedUrl, instruction: text }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Update failed");
      setRenderedUrl(data.imageUrl);
      setInstruction("");
    } catch (e) {
      setRenderError(e instanceof Error ? e.message : "Update failed");
    } finally {
      setRendering(false);
    }
  }

  // Auto-render the room the moment the agent commits a plan (it's the core of the app).
  useEffect(() => {
    if (
      !isBusy &&
      plan &&
      plan.items.length > 0 &&
      !renderedUrl &&
      !rendering &&
      !renderError &&
      !autoRenderRef.current
    ) {
      autoRenderRef.current = true;
      renderRoom();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isBusy, plan, renderedUrl, rendering, renderError]);

  const started = messages.length > 0;

  // Progress bar: climbs while the agent works + the image renders, snaps to 100 when done.
  useEffect(() => {
    if (!started) { setProgress(0); return; }
    if (renderedUrl) { setProgress(100); return; }
    setProgress((p) => (p < 8 ? 8 : p));
    const id = setInterval(() => {
      setProgress((p) => Math.min(p + Math.random() * 5 + 1, 92));
    }, 700);
    return () => clearInterval(id);
  }, [started, renderedUrl, renderError]);

  const phaseLabel = !plan
    ? "Reading your room & searching your catalog…"
    : "Generating your room…";

  return (
    <div className="min-h-full bg-black text-white">
      <header className="border-b border-white/[0.06]">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-5 py-4">
          <div>
            <p className="text-xs font-medium uppercase tracking-[0.2em] text-[#FF5C28]">
              Wayfair × Subconscious
            </p>
            <h1 className="text-xl font-bold tracking-tight">Room Architect</h1>
          </div>
          <p className="hidden text-right text-xs text-zinc-500 sm:block">
            Photo + budget in → furnished room out.<br />Perceive · plan · act.
          </p>
        </div>
      </header>

      <main className="mx-auto grid max-w-6xl gap-6 px-5 py-6 lg:grid-cols-[360px_1fr]">
        {/* LEFT: input + before photo */}
        <section className="space-y-4">
          <div className="rounded-2xl border border-white/[0.06] bg-[#111113] p-5">
            <label className="mb-1.5 block text-[11px] font-semibold uppercase tracking-[0.08em] text-zinc-500">
              Your room
            </label>
            <div
              onClick={() => fileInputRef.current?.click()}
              className="flex cursor-pointer items-center justify-center overflow-hidden rounded-xl border border-dashed border-white/10 bg-[#09090b] transition hover:border-white/25"
              style={{ minHeight: 180 }}
            >
              {preview ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={preview} alt="room" className="max-h-64 w-full object-cover" />
              ) : (
                <span className="px-4 py-10 text-center text-sm text-zinc-500">
                  Click to upload a photo of your room
                </span>
              )}
            </div>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => handleFile(e.target.files?.[0] ?? null)}
            />

            <label className="mb-1.5 mt-5 block text-[11px] font-semibold uppercase tracking-[0.08em] text-zinc-500">
              Desired style
            </label>
            <select
              value={style}
              onChange={(e) => setStyle(e.target.value)}
              className="w-full rounded-lg border border-white/10 bg-[#09090b] px-3 py-2.5 text-sm text-zinc-100 transition focus:border-white/25 focus:outline-none"
            >
              {STYLES.map((s) => (
                <option key={s} value={s}>
                  {s === "auto" ? "Surprise me (auto)" : s}
                </option>
              ))}
            </select>

            <label className="mb-1.5 mt-5 block text-[11px] font-semibold uppercase tracking-[0.08em] text-zinc-500">
              Room type
            </label>
            <select
              value={roomType}
              onChange={(e) => setRoomType(e.target.value)}
              className="w-full rounded-lg border border-white/10 bg-[#09090b] px-3 py-2.5 text-sm text-zinc-100 transition focus:border-white/25 focus:outline-none"
            >
              {ROOM_TYPES.map((r) => (
                <option key={r} value={r}>
                  {r === "auto" ? "Detect from photo" : r}
                </option>
              ))}
            </select>

            <label className="mb-1.5 mt-5 block text-[11px] font-semibold uppercase tracking-[0.08em] text-zinc-500">
              Vibe <span className="text-zinc-600">(optional)</span>
            </label>
            <div className="flex flex-wrap gap-2">
              {VIBES.map((v) => (
                <button
                  key={v}
                  type="button"
                  onClick={() => toggleVibe(v)}
                  className={`rounded-full border px-3 py-1 text-xs transition ${
                    vibes.includes(v)
                      ? "border-white bg-white text-black"
                      : "border-white/10 text-zinc-400 hover:border-white/25"
                  }`}
                >
                  {v}
                </button>
              ))}
            </div>

            <label className="mb-1.5 mt-5 block text-[11px] font-semibold uppercase tracking-[0.08em] text-zinc-500">
              Describe what you want <span className="text-zinc-600">(optional)</span>
            </label>
            <textarea
              value={brief}
              onChange={(e) => setBrief(e.target.value)}
              rows={3}
              placeholder='e.g. "a cozy reading nook with warm lighting and a green velvet chair"'
              className="w-full resize-none rounded-lg border border-white/10 bg-[#09090b] px-3 py-2.5 text-sm text-zinc-100 transition placeholder:text-zinc-600 focus:border-white/25 focus:outline-none"
            />

            <label className="mb-1.5 mt-5 block text-[11px] font-semibold uppercase tracking-[0.08em] text-zinc-500">
              Budget: <span className="text-[#FF5C28]">${budget.toLocaleString()}</span>
            </label>
            <input
              type="range"
              min={500}
              max={5000}
              step={100}
              value={budget}
              onChange={(e) => setBudget(Number(e.target.value))}
              className="w-full accent-[#FF5C28]"
            />

            <button
              type="button"
              onClick={furnish}
              disabled={!imageFile || isBusy}
              className="mt-6 w-full rounded-xl bg-[#FF5C28] py-3 text-sm font-semibold tracking-tight text-black transition hover:opacity-90 disabled:opacity-40"
            >
              {isBusy ? "Designing…" : "Furnish my room"}
            </button>
          </div>

          {error && (
            <p className="rounded-lg border border-red-900/50 bg-red-950/40 px-3 py-2 text-xs text-red-400">
              {error.message}
            </p>
          )}

          {/* Live activity */}
          {started && (
            <div className="rounded-2xl border border-white/[0.06] bg-[#111113] p-4">
              <p className="mb-3 text-xs font-medium uppercase tracking-wide text-zinc-400">
                Agent activity
              </p>
              <ol className="space-y-2">
                {activity.map((a, i) => (
                  <li key={i} className="flex gap-2 text-xs text-zinc-300">
                    <span className="text-[#FF5C28]">{a.kind === "search" ? "🔎" : "💭"}</span>
                    <span className={a.kind === "search" ? "font-medium" : "text-zinc-400"}>
                      {a.text}
                    </span>
                  </li>
                ))}
                {isBusy && (
                  <li className="flex items-center gap-2 text-xs text-zinc-500">
                    <span className="inline-block h-2 w-2 animate-pulse rounded-full bg-[#FF5C28]" />
                    working…
                  </li>
                )}
              </ol>
            </div>
          )}
        </section>

        {/* RIGHT: result */}
        <section className="space-y-4">
          {!started && (
            <div className="flex h-full min-h-[400px] flex-col items-center justify-center rounded-2xl border border-white/[0.06] bg-[#111113] text-center">
              <div className="text-6xl">🛋️</div>
              <p className="mt-4 max-w-sm text-zinc-400">
                Upload a room, set a budget, and the agent reads your style, searches the
                Wayfair catalog, and furnishes the space within budget.
              </p>
            </div>
          )}

          {started && (
            <>
              {!renderedUrl && (
                <div className="rounded-2xl border border-white/[0.06] bg-[#111113] p-6">
                  {!renderError ? (
                    <>
                      <div className="mb-3 flex items-center justify-between text-sm">
                        <span className="text-zinc-300">{phaseLabel}</span>
                        <span className="text-zinc-500">{Math.round(progress)}%</span>
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded-full bg-white/[0.06]">
                        <div
                          className="h-full rounded-full bg-[#FF5C28] transition-all duration-500"
                          style={{ width: `${progress}%` }}
                        />
                      </div>
                      <p className="mt-3 text-xs text-zinc-600">
                        Furnishing only from your catalog, then generating the room.
                      </p>
                    </>
                  ) : (
                    <div className="space-y-2">
                      <p className="rounded-lg border border-red-900/50 bg-red-950/40 px-3 py-2 text-xs text-red-400">
                        {renderError}
                      </p>
                      <button type="button" onClick={renderRoom} className="w-full rounded-xl bg-white py-2 text-sm font-bold text-black">
                        Re-render
                      </button>
                    </div>
                  )}
                </div>
              )}

              {renderedUrl && (
                <div className="rounded-2xl border border-white/[0.06] bg-[#111113] p-4">
                  {rendering && !renderedUrl && (
                    <div className="flex items-center justify-center gap-3 py-8 text-sm text-zinc-300">
                      <span className="inline-block h-3 w-3 animate-pulse rounded-full bg-[#FF5C28]" />
                      Rendering your room with AI… (~15-30s)
                    </div>
                  )}
                  {renderError && !rendering && (
                    <div className="space-y-2">
                      <p className="rounded-lg border border-red-900/50 bg-red-950/40 px-3 py-2 text-xs text-red-400">
                        {renderError}
                      </p>
                      <button
                        type="button"
                        onClick={renderRoom}
                        className="w-full rounded-xl bg-white py-2 text-sm font-bold text-black"
                      >
                        Re-render
                      </button>
                    </div>
                  )}
                  {renderedUrl && (
                    <div>
                      <div className="mb-3 flex items-center justify-between">
                        <span className="text-xs font-medium uppercase tracking-wide text-zinc-400">
                          {showBefore ? "Before" : "After · AI render"}
                        </span>
                        <button
                          type="button"
                          onClick={() => setShowBefore((v) => !v)}
                          className="rounded-full border border-zinc-700 px-3 py-1 text-xs text-zinc-300 hover:border-[#FF5C28]"
                        >
                          {showBefore ? "Show after" : "Show before"}
                        </button>
                      </div>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={showBefore ? preview! : renderedUrl}
                        alt="room render"
                        className="w-full rounded-xl border border-white/[0.06] object-cover"
                      />

                      {/* Shop the pieces — each links to its exact saved product */}
                      <div className="mt-4 space-y-2">
                        <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-zinc-500">
                          Shop the pieces
                        </p>
                        {plan?.items.map((it) => {
                          const p = byId.get(it.id);
                          if (!p) return null;
                          return (
                            <div key={it.id} className="flex items-center justify-between gap-3 text-sm">
                              <span className="min-w-0 truncate text-zinc-300">
                                <span className="capitalize text-zinc-500">{p.category}: </span>
                                {p.name}
                              </span>
                              <a
                                href={wayfairSearch(p)}
                                target="_blank"
                                rel="noreferrer"
                                className="shrink-0 font-semibold text-[#FF5C28] hover:underline"
                              >
                                ${p.price} · link ↗
                              </a>
                            </div>
                          );
                        })}
                      </div>

                      {/* Refine chat */}
                      <div className="mt-4">
                        <p className="mb-2 text-xs font-medium uppercase tracking-wide text-zinc-400">
                          Tweak it (type a change)
                        </p>
                        <div className="mb-2 flex flex-wrap gap-2">
                          {QUICK_EDITS.map((q) => (
                            <button
                              key={q}
                              type="button"
                              disabled={rendering}
                              onClick={() => refineRoom(q)}
                              className="rounded-full border border-zinc-700 px-3 py-1 text-xs text-zinc-300 transition hover:border-[#FF5C28] disabled:opacity-40"
                            >
                              {q}
                            </button>
                          ))}
                        </div>
                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            refineRoom(instruction);
                          }}
                          className="flex gap-2"
                        >
                          <input
                            value={instruction}
                            onChange={(e) => setInstruction(e.target.value)}
                            placeholder='e.g. "lighter couch", "make it cozier", "add a darker rug"'
                            disabled={rendering}
                            className="flex-1 rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm text-white placeholder:text-zinc-600"
                          />
                          <button
                            type="submit"
                            disabled={rendering || !instruction.trim()}
                            className="rounded-lg bg-[#FF5C28] px-4 py-2 text-sm font-bold text-black disabled:opacity-40"
                          >
                            {rendering ? "…" : "Update"}
                          </button>
                        </form>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {renderedUrl && plan?.detectedStyle && (
                <div className="rounded-2xl border border-white/[0.06] bg-[#111113] p-5">
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="rounded-full bg-[#FF5C28] px-3 py-1 text-xs font-bold uppercase tracking-wide text-black">
                      {plan.detectedStyle}
                    </span>
                    {plan.roomType && (
                      <span className="text-sm text-zinc-400">{plan.roomType}</span>
                    )}
                  </div>

                  <p className="mt-3 text-sm text-zinc-300">
                    <span className="font-bold text-white">{plan.items.length} pieces</span> added ·{" "}
                    <span className="font-bold text-white">${total.toLocaleString()}</span> total ·{" "}
                    <span className={underBudget ? "text-emerald-400" : "text-red-400"}>
                      ${Math.abs(budget - total).toLocaleString()} {underBudget ? "under" : "over"} budget
                    </span>
                  </p>

                  {plan.summary && (
                    <p className="mt-3 text-sm leading-relaxed text-zinc-300">{plan.summary}</p>
                  )}

                  {plan.scoreBefore != null && plan.scoreAfter != null && (
                    <div className="mt-4 flex items-center gap-3 text-sm">
                      <span className="text-xs uppercase tracking-wide text-zinc-500">Room score</span>
                      <span className="rounded-md bg-red-500/20 px-2 py-0.5 font-bold text-red-300">
                        {plan.scoreBefore}/10
                      </span>
                      <span className="text-[#FF5C28]">→</span>
                      <span className="rounded-md bg-emerald-500/20 px-2 py-0.5 font-bold text-emerald-300">
                        {plan.scoreAfter}/10
                      </span>
                    </div>
                  )}

                  {plan.painPoints && plan.painPoints.length > 0 && (
                    <div className="mt-4">
                      <p className="mb-2 text-xs font-medium uppercase tracking-wide text-zinc-400">
                        What&apos;s holding this room back
                      </p>
                      <ul className="space-y-1">
                        {plan.painPoints.map((p, i) => (
                          <li key={i} className="flex gap-2 text-sm text-zinc-300">
                            <span className="text-red-400">✗</span>
                            {p}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {plan.suggestions && plan.suggestions.length > 0 && (
                    <div className="mt-4">
                      <p className="mb-2 text-xs font-medium uppercase tracking-wide text-zinc-400">
                        Suggestions
                      </p>
                      <ul className="space-y-1">
                        {plan.suggestions.map((s, i) => (
                          <li key={i} className="flex gap-2 text-sm text-zinc-300">
                            <span className="text-emerald-400">+</span>
                            {s}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                </div>
              )}

              {renderedUrl && plan && plan.items.length > 0 && (
                <>
                  {/* budget bar */}
                  <div className="rounded-2xl border border-white/[0.06] bg-[#111113] p-5">
                    <div className="mb-2 flex items-center justify-between text-sm">
                      <span className="text-zinc-400">
                        {plan.items.length} items · total{" "}
                        <span className="font-bold text-white">${total.toLocaleString()}</span> of ${budget.toLocaleString()}
                      </span>
                      <span
                        className={`rounded-full px-3 py-1 text-xs font-bold ${
                          underBudget ? "bg-emerald-500/20 text-emerald-300" : "bg-red-500/20 text-red-300"
                        }`}
                      >
                        {underBudget ? `$${(budget - total).toLocaleString()} under budget` : "over budget"}
                      </span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-zinc-800">
                      <div
                        className={`h-full rounded-full ${underBudget ? "bg-emerald-500" : "bg-red-500"}`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>

                  {/* product grid */}
                  <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                    {plan.items.map((it) => {
                      const p = byId.get(it.id)!;
                      return <ProductCard key={it.id} product={p} reason={it.reason} />;
                    })}
                  </div>
                </>
              )}

            </>
          )}
        </section>
      </main>
    </div>
  );
}
