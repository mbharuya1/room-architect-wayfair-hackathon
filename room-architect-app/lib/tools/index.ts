import { tool } from "ai";
import { z } from "zod";
import { fetchCatalog } from "@/lib/catalog";

/**
 * Room Architect tools — the agent perceives the room, searches the catalog,
 * then commits a final furnishing plan.
 */
export const searchProducts = tool({
  description:
    "Search the Wayfair furniture catalog. Filter by category (sofa, rug, floor lamp, coffee table, accent chair, plant, wall art, media console, bookshelf, ottoman, side table, bed, nightstand, dining table, desk, curtains), style (mid-century, modern, boho, scandinavian, industrial, traditional), and/or a max price. Returns matching products with id, price, and dimensions.",
  inputSchema: z.object({
    category: z.string().optional().describe("Furniture category to filter by"),
    style: z.string().optional().describe("Design style to filter by"),
    maxPrice: z.number().optional().describe("Maximum price per item in USD"),
  }),
  execute: async ({ category, style, maxPrice }) => {
    const catalog = await fetchCatalog();
    let results = catalog.map((p) => ({
      id: p.id,
      name: p.name,
      category: p.category,
      style: p.style.join("/"),
      price: p.price,
      description: p.description,
    }));
    if (category)
      results = results.filter((p) =>
        p.category.toLowerCase().includes(category.toLowerCase()),
      );
    if (style)
      results = results.filter((p) =>
        p.style.toLowerCase().includes(style.toLowerCase()),
      );
    if (typeof maxPrice === "number")
      results = results.filter((p) => p.price <= maxPrice);
    return { count: results.length, results };
  },
});

export const proposeFurnishing = tool({
  description:
    "Commit the FINAL furnishing plan. Call this once, last, after you have decided which products to buy. Pick real product ids from the catalog. The UI renders this as the furnished room board.",
  inputSchema: z.object({
    roomType: z.string().describe("e.g. living room, bedroom, home office"),
    detectedStyle: z.string().describe("The style you read from the room photo"),
    summary: z
      .string()
      .describe("1-2 sentence read of the room and your design intent"),
    painPoints: z
      .array(z.string())
      .describe(
        "3-4 specific problems holding the CURRENT room back (e.g. 'single bare bulb, no ambient lighting', 'empty walls', 'no soft textiles', 'dated furniture'). Short phrases.",
      ),
    scoreBefore: z
      .number()
      .describe("Aesthetic score of the room AS-IS now, 1-10"),
    scoreAfter: z
      .number()
      .describe("Aesthetic score of the room AFTER your furnishing plan, 1-10"),
    suggestions: z
      .array(z.string())
      .describe(
        "2-3 short extra suggestions or tips beyond the purchased items (e.g. 'swap the bare bulb for a warm 2700K bulb', 'a runner rug would soften the entry', 'paint an accent wall in warm white'). Short phrases.",
      ),
    items: z
      .array(
        z.object({
          id: z.string().describe("Catalog product id"),
          reason: z
            .string()
            .describe("Why this item, tied to the room (style/size/gap it fills)"),
        }),
      )
      .describe("The chosen products"),
  }),
  execute: async ({ roomType, detectedStyle, summary, painPoints, scoreBefore, scoreAfter, suggestions, items }) => {
    // Validate ids against the live collector catalog; compute real total server-side.
    const catalog = await fetchCatalog();
    const resolved = items
      .map((it) => {
        const p = catalog.find((c) => c.id === it.id);
        return p ? { id: p.id, price: p.price, reason: it.reason } : null;
      })
      .filter(Boolean) as { id: string; price: number; reason: string }[];
    const total = resolved.reduce((s, r) => s + r.price, 0);
    return {
      roomType,
      detectedStyle,
      summary,
      painPoints,
      scoreBefore,
      scoreAfter,
      suggestions,
      itemCount: resolved.length,
      total,
      committed: true,
    };
  },
});

/**
 * Example tools for the hackathon starter.
 *
 * Add your own tools here — connect APIs, databases, Cloudflare Workers,
 * Baseten endpoints, or wrap MCP server tools (see lib/tools/mcp-tools.ts).
 */
export const getWeather = tool({
  description: "Get the current weather for a city",
  inputSchema: z.object({
    city: z.string().describe("City name, e.g. Boston"),
    units: z
      .enum(["fahrenheit", "celsius"])
      .optional()
      .describe("Temperature units"),
  }),
  execute: async ({ city, units = "fahrenheit" }) => {
    const tempF = 55 + Math.floor(Math.random() * 30);
    const tempC = Math.round(((tempF - 32) * 5) / 9);
    return {
      city,
      condition: ["sunny", "cloudy", "rainy", "windy"][
        Math.floor(Math.random() * 4)
      ],
      temperature: units === "celsius" ? tempC : tempF,
      units,
      source: "demo-tool",
    };
  },
});

export const calculate = tool({
  description: "Evaluate a basic math expression (numbers and + - * / parentheses)",
  inputSchema: z.object({
    expression: z
      .string()
      .describe("Math expression, e.g. (17 * 23) + 4"),
  }),
  execute: async ({ expression }) => {
    const sanitized = expression.replace(/[^0-9+\-*/().\s]/g, "");
    if (!sanitized.trim()) {
      return { error: "Invalid expression" };
    }
    const result = Function(`"use strict"; return (${sanitized})`)();
    return { expression, result };
  },
});

export const webSearch = tool({
  description:
    "Search the web for information. Replace this stub with Tavily, SerpAPI, or your own search API.",
  inputSchema: z.object({
    query: z.string().describe("Search query"),
    maxResults: z.number().min(1).max(10).optional(),
  }),
  execute: async ({ query, maxResults = 3 }) => {
    await new Promise((resolve) => setTimeout(resolve, 800));
    return {
      query,
      results: Array.from({ length: maxResults }, (_, i) => ({
        title: `Result ${i + 1} for "${query}"`,
        url: `https://example.com/search?q=${encodeURIComponent(query)}&r=${i + 1}`,
        snippet:
          "Replace lib/tools/index.ts webSearch with a real API call during the hackathon.",
      })),
      note: "Stub — wire up a real search provider to go further.",
    };
  },
});

export const runLongTask = tool({
  description:
    "Run a multi-step background task. Use for demos of long-running agent work.",
  inputSchema: z.object({
    taskName: z.string().describe("Short label for the task"),
    steps: z
      .number()
      .min(1)
      .max(8)
      .optional()
      .describe("Number of simulated steps"),
  }),
  execute: async ({ taskName, steps = 4 }) => {
    const log: string[] = [];
    for (let i = 1; i <= steps; i++) {
      await new Promise((resolve) => setTimeout(resolve, 600));
      log.push(`Step ${i}/${steps}: processed "${taskName}"`);
    }
    return {
      taskName,
      status: "complete",
      stepsCompleted: steps,
      log,
    };
  },
});

export const chatTools = {
  getWeather,
  calculate,
};

export const agentTools = {
  getWeather,
  calculate,
  webSearch,
  runLongTask,
};

export const designTools = {
  searchProducts,
  proposeFurnishing,
};
