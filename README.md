# Room Architect

**Wayfair × Subconscious Hackathon · Track 1 — Consumer Shopping Experience**

Upload a photo of a room, set a budget, and an AI agent reads the space, picks cohesive furniture from a Wayfair-sourced catalog, then renders a photorealistic image of your furnished room with shoppable links to every piece.

```
photo + budget ──▶ agent reads room & searches catalog ──▶ furnishing plan ──▶ AI-rendered room + shop links
```

---

## What's in this repo

This is a **two-app project** that shares one Supabase database:

| App | Purpose |
|---|---|
| [`room-architect-app/`](./room-architect-app) | The main demo. A Next.js app with the **Room Architect** tool-loop agent (Subconscious TIM-Qwen3.6-27B + Vercel AI SDK) that perceives the room from a photo, searches the catalog, commits a furnishing plan within budget, and renders the result with OpenAI `gpt-image-1`. |
| [`furniture-collector/`](./furniture-collector) | Internal tool for building the catalog. Drag-drop Wayfair product screenshots; OpenAI `gpt-4o-mini` vision extracts `{name, price, category, style, description, url}` into a shared Supabase `furniture` table. |

The two apps are decoupled — the only thing they share is the Supabase catalog table.

---

## Architecture

```
┌───────────────────────────┐         ┌──────────────────────────────┐
│  furniture-collector      │         │  room-architect-app          │
│  (catalog ingestion tool) │         │  (Room Architect demo)       │
│                           │         │                              │
│  Wayfair screenshots      │         │  Room photo + budget         │
│           │               │         │             │                │
│           ▼               │         │             ▼                │
│  OpenAI gpt-4o-mini       │         │  Subconscious TIM agent      │
│  → product JSON           │         │  (designAgent)               │
│           │               │         │  ├─ searchProducts           │
│           ▼               │         │  └─ proposeFurnishing        │
│  ┌────────────────────────┼─────────┼─────────────────┐            │
│  │   Supabase `furniture` table (shared catalog)      │            │
│  └────────────────────────┼─────────┼─────────────────┘            │
│                           │         │             │                │
│                           │         │             ▼                │
│                           │         │  /api/render                 │
│                           │         │  OpenAI gpt-image-1          │
│                           │         │  → furnished room render     │
└───────────────────────────┘         └──────────────────────────────┘
```

---

## Tech stack

- **Next.js 16** (App Router) · **React 19** · **TypeScript 5** · **Tailwind v4**
- **Vercel AI SDK v6** (`ToolLoopAgent`, `createAgentUIStreamResponse`, `useChat`)
- **Subconscious** TIM-Qwen3.6-27B (agent reasoning) via OpenAI-compatible API
- **OpenAI** `gpt-4o-mini` (product extraction) and `gpt-image-1` (room rendering)
- **Replicate** `adirik/interior-design` (optional image-gen fallback)
- **Supabase** Postgres (shared catalog)
- **zod** (tool input schemas)

---

## Quick start

You need a Supabase project, a Subconscious API key, and an OpenAI API key.

### 1. Create the Supabase table

```sql
create table furniture (
  id          uuid primary key default gen_random_uuid(),
  name        text,
  category    text,
  style       text,
  description text,
  price       numeric,
  url         text,
  image_data  text,
  added_by    text,
  created_at  timestamptz default now()
);
```

### 2. Run the catalog tool

```bash
cd furniture-collector
cp .env.example .env.local        # fill in the keys
npm install
npm run dev                       # http://localhost:3000
```

Drag in 20+ Wayfair product screenshots to seed the catalog.

### 3. Run the Room Architect

```bash
cd ../room-architect-app
cp .env.example .env.local        # fill in the keys (same Supabase, plus Subconscious)
npm install
npm run dev                       # http://localhost:3000 (run on a different port if needed)
```

Upload a room photo, set a budget, click **Furnish my room**.

---

## Environment variables

### `furniture-collector/.env.local`
```
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_ANON_KEY=
OPENAI_API_KEY=
```

### `room-architect-app/.env.local`
```
SUBCONSCIOUS_API_KEY=                # https://www.subconscious.dev/platform
OPENAI_API_KEY=                      # for /api/render (gpt-image-1)
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_ANON_KEY=
# REPLICATE_API_TOKEN=               # optional fallback for image generation
```

---

## How the agent works

The Room Architect uses a `ToolLoopAgent` with two tools:

- **`searchProducts`** — filters the Supabase catalog by `category`, `style`, and/or `maxPrice`. The agent calls this several times per session for different needs (seating, lighting, rug, storage, decor).
- **`proposeFurnishing`** — the structured commit. Schema includes `roomType`, `detectedStyle`, `summary`, `painPoints[]`, `scoreBefore`, `scoreAfter`, `suggestions[]`, and `items[{id, reason}]`. The server-side `execute` validates every product id against the live catalog and computes the real total.

The system prompt walks the model through a 4-step plan: **read the room → search the catalog → stay under budget → commit a final structured plan.** Up to 20 tool steps, thinking disabled for speed.

The moment the plan lands, the UI auto-calls `/api/render`, which sends the original room photo as the primary image plus the chosen products' screenshots as references to OpenAI `gpt-image-1`'s image-edit endpoint. The prompt pins the room identity (walls, flooring, camera angle) and asks the model to only add the chosen furniture into the existing space.

---

## Hackathon

Built for the **Wayfair × Subconscious Hackathon** with support from Baseten and Cloudflare.

This project targets **Track 1 — Consumer Shopping Experience**: improving discovery and the buyer experience for furniture.

---

## License

[MIT](./LICENSE)
