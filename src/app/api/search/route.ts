import { db } from "@/lib/db";
import { fail, identityFrom } from "@/lib/http";
import { embed } from "@/lib/sarvam";

export const maxDuration = 60;

// Message vectors are reused while this server instance stays warm.
const cache = new Map<string, number[]>();

function cosine(a: number[], b: number[]) {
  let dot = 0,
    x = 0,
    y = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    x += a[i] * a[i];
    y += b[i] * b[i];
  }
  return dot / Math.sqrt(x * y || 1);
}

/**
 * "Find a memory": EmbeddingGemma 2 on Sarvam Token Factory matches a question
 * in any language against what the family has said.
 */
export async function POST(req: Request) {
  try {
    const id = identityFrom(req);
    const { query } = await req.json();
    const q = String(query ?? "").trim().slice(0, 200);
    if (!q) return Response.json({ error: "Type what you are looking for" }, { status: 400 });

    const messages = await db.listMessages(id, 200);
    if (!messages.length) return Response.json({ matches: [] });

    const missing = messages.filter((m) => !cache.has(m.id));
    for (let i = 0; i < missing.length; i += 50) {
      const batch = missing.slice(i, i + 50);
      const vectors = await embed(batch.map((m) => `title: none | text: ${m.translations["en-IN"] ?? m.original_text}`));
      batch.forEach((m, j) => cache.set(m.id, vectors[j]));
    }
    const [qv] = await embed([`task: search result | query: ${q}`]);
    const matches = messages
      .map((m) => ({ id: m.id, score: Number(cosine(qv, cache.get(m.id)!).toFixed(3)) }))
      .sort((a, b) => b.score - a.score)
      .slice(0, 4);
    return Response.json({ matches });
  } catch (e) {
    return fail(e);
  }
}
