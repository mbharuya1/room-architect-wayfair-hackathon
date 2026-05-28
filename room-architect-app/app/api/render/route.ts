// Re-renders the user's room photo with the chosen furniture placed in it.
// Supports two providers, picked by whichever env key is present:
//   - OPENAI_API_KEY  -> gpt-image-1 image edit (keeps the real room, adds furniture)
//   - REPLICATE_API_TOKEN -> interior-design model (redesigns the room photo)

export const maxDuration = 300;

function buildPrompt(style: string, roomType: string, products: string[], hasRefs: boolean) {
  return [
    `Furnish and stage THIS EXACT room (shown in the first image).`,
    `CRITICAL: keep the room's walls, wall color, window, door, ceiling, flooring, lighting fixtures, camera angle, framing and proportions IDENTICAL to the first image. Do NOT zoom in, crop, rotate, or change the perspective or the room shape. Only add furniture and decor into the existing empty space.`,
    hasRefs
      ? `Place these EXACT products, shown in the reference images that follow, reproducing each one's color, material, shape and design precisely: ${products.join("; ")}.`
      : `Add these furniture pieces, placed naturally and to scale: ${products.join(", ")}.`,
    `Cohesive ${style} style${roomType ? `, a ${roomType}` : ""}. Photorealistic with realistic lighting and shadows; tidy, magazine-quality.`,
  ].join(" ");
}

function buildRefinePrompt(instruction: string) {
  return [
    `Edit this furnished room photo. Apply this change: ${instruction}.`,
    `Keep the same room, layout, furniture placement and camera perspective.`,
    `Only apply the requested change. Photorealistic, magazine-quality.`,
  ].join(" ");
}

function dataUrlToBuffer(dataUrl: string): { buffer: Buffer; mime: string } {
  const m = dataUrl.match(/^data:([^;]+);base64,(.*)$/);
  if (!m) throw new Error("Invalid image data URL");
  return { mime: m[1], buffer: Buffer.from(m[2], "base64") };
}

async function renderWithOpenAI(
  image: string,
  prompt: string,
  productImages: string[] = [],
): Promise<string> {
  const form = new FormData();
  form.append("model", "gpt-image-1");
  form.append("prompt", prompt);
  form.append("size", "1536x1024"); // landscape to match room photos (no zoom/crop)
  form.append("quality", "low"); // fast renders for the demo

  // Room is the primary image; product screenshots follow as references.
  const room = dataUrlToBuffer(image);
  form.append("image[]", new Blob([new Uint8Array(room.buffer)], { type: room.mime }), "room.png");
  productImages.slice(0, 6).forEach((p, i) => {
    try {
      const b = dataUrlToBuffer(p);
      form.append("image[]", new Blob([new Uint8Array(b.buffer)], { type: b.mime }), `product${i}.png`);
    } catch {
      /* skip bad image */
    }
  });

  const res = await fetch("https://api.openai.com/v1/images/edits", {
    method: "POST",
    headers: { Authorization: `Bearer ${process.env.OPENAI_API_KEY}` },
    body: form,
  });
  if (!res.ok) {
    const txt = await res.text();
    throw new Error(`OpenAI image edit failed: ${res.status} ${txt.slice(0, 300)}`);
  }
  const json = await res.json();
  const b64 = json?.data?.[0]?.b64_json;
  if (!b64) throw new Error("OpenAI returned no image");
  return `data:image/png;base64,${b64}`;
}

async function renderWithReplicate(
  image: string,
  prompt: string,
): Promise<string> {
  // adirik/interior-design: takes a room image + prompt, returns a redesign.
  const create = await fetch(
    "https://api.replicate.com/v1/models/adirik/interior-design/predictions",
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${process.env.REPLICATE_API_TOKEN}`,
        "Content-Type": "application/json",
        Prefer: "wait",
      },
      body: JSON.stringify({
        input: {
          image,
          prompt,
          guidance_scale: 15,
          negative_prompt:
            "lowres, watermark, banner, logo, text, deformed, blurry, distorted room",
          prompt_strength: 0.8,
          num_inference_steps: 35,
        },
      }),
    },
  );
  if (!create.ok) {
    const txt = await create.text();
    throw new Error(`Replicate failed: ${create.status} ${txt.slice(0, 300)}`);
  }
  let pred = await create.json();
  // Poll if not finished (Prefer: wait usually returns terminal state).
  for (let i = 0; i < 60 && pred.status !== "succeeded" && pred.status !== "failed"; i++) {
    await new Promise((r) => setTimeout(r, 1500));
    const poll = await fetch(pred.urls.get, {
      headers: { Authorization: `Bearer ${process.env.REPLICATE_API_TOKEN}` },
    });
    pred = await poll.json();
  }
  if (pred.status !== "succeeded") throw new Error("Replicate did not succeed");
  const out = Array.isArray(pred.output) ? pred.output[0] : pred.output;
  if (!out) throw new Error("Replicate returned no image");
  return out as string;
}

export async function POST(request: Request) {
  try {
    const { image, style, roomType, products, instruction, productImages } = await request.json();
    if (!image) {
      return Response.json({ error: "Missing image" }, { status: 400 });
    }
    const refs: string[] = Array.isArray(productImages) ? productImages.filter(Boolean) : [];
    const prompt = instruction
      ? buildRefinePrompt(instruction)
      : buildPrompt(style || "modern", roomType || "", Array.isArray(products) ? products : [], refs.length > 0);

    if (process.env.OPENAI_API_KEY) {
      const url = await renderWithOpenAI(image, prompt, instruction ? [] : refs);
      return Response.json({ imageUrl: url, provider: "openai" });
    }
    if (process.env.REPLICATE_API_TOKEN) {
      const url = await renderWithReplicate(image, prompt);
      return Response.json({ imageUrl: url, provider: "replicate" });
    }
    return Response.json(
      { error: "No image-gen key set. Add OPENAI_API_KEY or REPLICATE_API_TOKEN to .env.local." },
      { status: 500 },
    );
  } catch (e) {
    return Response.json(
      { error: e instanceof Error ? e.message : "Render failed" },
      { status: 500 },
    );
  }
}
