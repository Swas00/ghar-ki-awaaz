import { db } from "@/lib/db";
import { fail, identityFrom } from "@/lib/http";
import { LANG_CODES } from "@/lib/langs";
import { speak } from "@/lib/sarvam";

export const maxDuration = 60;

/** Bulbul: say a short line aloud, e.g. "how to greet Nani in Odia" from the call nudge. */
export async function POST(req: Request) {
  try {
    const id = identityFrom(req);
    await db.getFamily(id); // members only
    const { text, lang } = await req.json();
    const t = String(text ?? "").trim();
    if (!t || t.length > 400) return Response.json({ error: "Text must be 1-400 characters" }, { status: 400 });
    if (!LANG_CODES.has(lang)) return Response.json({ error: "Unknown language" }, { status: 400 });
    const audio = await speak(t, lang, "female");
    return Response.json(audio);
  } catch (e) {
    return fail(e);
  }
}
