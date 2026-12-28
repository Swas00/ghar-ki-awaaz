import { connection } from "next/server";
import { db } from "@/lib/db";
import { fail, identityFrom } from "@/lib/http";
import { normaliseLang } from "@/lib/langs";
import { parseResult, startParse, translate } from "@/lib/sarvam";

export const maxDuration = 60;

/** Sarvam Document AI: start reading a photo of a letter, card or prescription. */
export async function POST(req: Request) {
  try {
    const id = identityFrom(req);
    await db.getFamily(id); // members only
    const file = (await req.formData()).get("photo");
    if (!(file instanceof Blob) || file.size === 0) return Response.json({ error: "No photo received" }, { status: 400 });
    if (file.size > 4_000_000) return Response.json({ error: "Photo is too large" }, { status: 413 });
    const name = file.type === "application/pdf" ? "letter.pdf" : file.type === "image/png" ? "letter.png" : "letter.jpg";
    return Response.json({ jobId: await startParse(file, name) });
  } catch (e) {
    return fail(e);
  }
}

/** Poll the job; once read, Mayura translates it into the reader's language. */
export async function GET(req: Request) {
  await connection();
  try {
    const id = identityFrom(req);
    const family = await db.getFamily(id);
    const me = family.members.find((m) => m.id === id.memberId)!;
    const jobId = new URL(req.url).searchParams.get("job") ?? "";
    if (!/^[\w-]{4,80}$/.test(jobId)) return Response.json({ error: "Unknown letter" }, { status: 400 });

    const original = await parseResult(jobId);
    if (original === null) return Response.json({ done: false });
    if (!original) return Response.json({ error: "Couldn't find any writing in that photo." }, { status: 422 });

    // Mayura takes up to 1000 characters at a time.
    const chunks: string[] = [];
    let chunk = "";
    for (const line of original.slice(0, 2400).split("\n")) {
      if (chunk && chunk.length + line.length > 900) {
        chunks.push(chunk);
        chunk = "";
      }
      chunk += (chunk ? "\n" : "") + line.slice(0, 900);
    }
    if (chunk) chunks.push(chunk);

    const parts: string[] = [];
    let source: string | null = null;
    for (const c of chunks) {
      const r = await translate(c, "auto", me.language_code);
      source ??= r.source;
      // Already in the reader's language: keep the words as written.
      parts.push(r.source && normaliseLang(r.source, me.language_code) === me.language_code ? c : r.text);
    }
    return Response.json({ done: true, text: parts.join("\n"), original, source });
  } catch (e) {
    return fail(e);
  }
}
