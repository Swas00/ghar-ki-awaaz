import { db } from "@/lib/db";
import { fail, identityFrom } from "@/lib/http";

/** Stream a stored voice note or generated speech clip (family members only). */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const id = identityFrom(req);
    const { id: audioId } = await ctx.params;
    const audio = await db.getAudio(id, audioId);
    if (!audio) return Response.json({ error: "Not found" }, { status: 404 });
    return new Response(Buffer.from(audio.b64, "base64"), {
      headers: { "Content-Type": audio.mime, "Cache-Control": "private, max-age=86400" },
    });
  } catch (e) {
    return fail(e);
  }
}
