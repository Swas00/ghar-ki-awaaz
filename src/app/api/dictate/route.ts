import { db } from "@/lib/db";
import { fail, identityFrom } from "@/lib/http";
import { dictate } from "@/lib/sarvam";

export const maxDuration = 60;

/** Sarvam Dictate: speak, and get a clean written message to check before sending. */
export async function POST(req: Request) {
  try {
    const id = identityFrom(req);
    const file = (await req.formData()).get("audio");
    if (!(file instanceof Blob) || file.size === 0) return Response.json({ error: "No audio received" }, { status: 400 });
    if (file.size > 2_500_000) return Response.json({ error: "Recording is too long" }, { status: 413 });
    const family = await db.getFamily(id);
    const me = family.members.find((m) => m.id === id.memberId)!;
    const ext = file.type.includes("mp4") ? "m4a" : file.type.includes("ogg") ? "ogg" : "webm";
    const text = await dictate(file, `dictation.${ext}`, me.language_code, family.members.map((m) => m.name));
    if (!text) return Response.json({ error: "Couldn't hear anything. Try again a little closer to the mic." }, { status: 422 });
    return Response.json({ text });
  } catch (e) {
    return fail(e);
  }
}
