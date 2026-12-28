import { connection } from "next/server";
import { db } from "@/lib/db";
import { fail, identityFrom } from "@/lib/http";
import { parseResult, startParse, translate } from "@/lib/sarvam";

export const maxDuration = 60;

const SCRIPTS: [string, RegExp][] = [
  ["en-IN", /[A-Za-z]/g],
  ["hi-IN", /[\u0900-\u097F]/g],
  ["bn-IN", /[\u0980-\u09FF]/g],
  ["pa-IN", /[\u0A00-\u0A7F]/g],
  ["gu-IN", /[\u0A80-\u0AFF]/g],
  ["od-IN", /[\u0B00-\u0B7F]/g],
  ["ta-IN", /[\u0B80-\u0BFF]/g],
  ["te-IN", /[\u0C00-\u0C7F]/g],
  ["kn-IN", /[\u0C80-\u0CFF]/g],
  ["ml-IN", /[\u0D00-\u0D7F]/g],
];

const dominantScript = (text: string) =>
  SCRIPTS.map(([code, re]) => [code, text.match(re)?.length ?? 0] as const).sort((a, b) => b[1] - a[1])[0][0];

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

    // Judge the language by the script on the page: guessing wrong would reword a
    // prescription. Devanagari is Hindi or Marathi, so a Marathi reader keeps theirs.
    const script = dominantScript(original);
    const source = script === "hi-IN" && me.language_code === "mr-IN" ? "mr-IN" : script;
    // Already in the reader's language: show the words exactly as written.
    if (source === me.language_code) return Response.json({ done: true, text: original.slice(0, 2400), original, source });

    const parts: string[] = [];
    for (const c of chunks) parts.push((await translate(c, source, me.language_code, true)).text);
    return Response.json({ done: true, text: parts.join("\n"), original, source });
  } catch (e) {
    return fail(e);
  }
}
