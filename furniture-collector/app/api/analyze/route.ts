// Reads furniture details (name, price, category, style) off a Wayfair screenshot
// using OpenAI vision, so the collector form auto-fills.

export const maxDuration = 60;

const CATEGORIES =
  "sofa, sectional, accent chair, coffee table, side table, rug, floor lamp, table lamp, media console, bookshelf, bed, nightstand, dresser, dining table, desk, wall art, plant, curtains, ottoman";
const STYLES =
  "mid-century, scandinavian, modern, boho, industrial, traditional";

export async function POST(request: Request) {
  try {
    const { image } = await request.json();
    if (!image) return Response.json({ error: "Missing image" }, { status: 400 });

    const res = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${process.env.OPENAI_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: "gpt-4o-mini",
        messages: [
          {
            role: "user",
            content: [
              {
                type: "text",
                text: `This is a screenshot of a Wayfair furniture product page. Return JSON with: name (product name), price (number in USD, no symbol), category (one of: ${CATEGORIES}), style (one of: ${STYLES}), description (one short phrase capturing the product's APPEARANCE for an image generator: color, material, and key features, e.g. "black metal bed with a tall slatted headboard" or "cream bouclé curved sofa with wood legs"), url (the full Wayfair product URL if it is visible ANYWHERE in the screenshot, e.g. in the browser address bar; otherwise empty string ""). Infer category and style from the product's look if not explicitly stated.`,
              },
              { type: "image_url", image_url: { url: image } },
            ],
          },
        ],
        response_format: { type: "json_object" },
        max_tokens: 300,
      }),
    });

    const j = await res.json();
    if (!res.ok) {
      return Response.json(
        { error: j?.error?.message || "Vision request failed" },
        { status: 500 },
      );
    }
    const data = JSON.parse(j.choices[0].message.content);
    return Response.json(data);
  } catch (e) {
    return Response.json(
      { error: e instanceof Error ? e.message : "Analyze failed" },
      { status: 500 },
    );
  }
}
